import { X509Certificate, createHash, createHmac } from "node:crypto";

import { readEnv, type EnvSource } from "../utils/env.ts";
import { parseCertificate } from "./pdf-ltv.ts";
import { PdfSealError, type SealIdentity } from "./pdf-seal.ts";
import { CMS_OIDS, hasEcKey } from "./signer-cms.ts";

// The install's seal, signed by a certificate authority's remote signing
// service with the Cloud Signature Consortium (CSC) API.
//
// Certificate authorities whose roots PDF readers trust (Adobe's AATL) keep
// document-signing keys on their own hardware, and sign hashes through a
// CSC service instead of handing out a key file. Here the install signs in
// to that service with its own account (SEAL_CSC_*), unattended, reads the
// certificate once, and for each seal asks the service to sign the hash of
// the seal's signed attributes. The CMS around the signature is built in
// pdf-seal.ts as for any other seal.
//
// Two dialects of the API are spoken: v1 (SSL.com eSigner calls its own
// "v0", and uses v1's field names) and v2. If the service fails, the seal
// fails: the operator asked for the authority's seal, so the install does
// not quietly use its own key instead.

const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_TOKEN_LIFETIME_S = 3600;
// A token is renewed this long before the service says it expires.
const TOKEN_MARGIN_S = 60;
// The most credentials looked at when none is named.
const MAX_CREDENTIALS = 10;
const TOTP_STEP_S = 30;
const TOTP_DIGITS = 6;

export class CscSealError extends PdfSealError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CscSealError";
  }
}

export type CscApiVersion = "v1" | "v2";

export type CscSealConfig = {
  apiUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  username?: string;
  password?: string;
  credentialId?: string;
  pin?: string;
  /** Base32, as authenticator apps take it. */
  totpSecret?: string;
  clientData?: string;
  version: CscApiVersion;
};

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** v1 for services under a /v0 or /v1 path (SSL.com's is /csc/v0), else v2. */
function defaultVersion(apiUrl: string): CscApiVersion {
  let path = apiUrl;

  try {
    path = new URL(apiUrl).pathname;
  } catch {
    // Checked by the caller.
  }

  return /\/v[01]\/*$/i.test(path) ? "v1" : "v2";
}

/**
 * The remote seal's settings, or null when SEAL_CSC_API_URL is not set.
 * Throws when they are set but incomplete.
 */
export function cscSealConfigFromEnv(env: EnvSource): CscSealConfig | null {
  const apiUrl = readEnv(env, "SEAL_CSC_API_URL");

  if (!apiUrl) {
    return null;
  }

  try {
    new URL(apiUrl);
  } catch {
    throw new PdfSealError("SEAL_CSC_API_URL is not a URL.");
  }

  const clientId = readEnv(env, "SEAL_CSC_CLIENT_ID");

  if (!clientId) {
    throw new PdfSealError(
      "SEAL_CSC_API_URL is set, so SEAL_CSC_CLIENT_ID is needed too.",
    );
  }

  const username = readEnv(env, "SEAL_CSC_USERNAME");
  const password = readEnv(env, "SEAL_CSC_PASSWORD");

  if (Boolean(username) !== Boolean(password)) {
    throw new PdfSealError(
      "Set both SEAL_CSC_USERNAME and SEAL_CSC_PASSWORD, or neither.",
    );
  }

  const versionValue = readEnv(env, "SEAL_CSC_API_VERSION")?.toLowerCase();

  if (versionValue && versionValue !== "v1" && versionValue !== "v2") {
    throw new PdfSealError('SEAL_CSC_API_VERSION must be "v1" or "v2".');
  }

  const totpSecret = readEnv(env, "SEAL_CSC_TOTP_SECRET");

  if (totpSecret) {
    // Read now, so a mistyped secret shows at startup, not at the first seal.
    decodeBase32(totpSecret);
  }

  const base = trimSlash(apiUrl);

  return {
    apiUrl: base,
    clientData: readEnv(env, "SEAL_CSC_CLIENT_DATA"),
    clientId,
    clientSecret: readEnv(env, "SEAL_CSC_CLIENT_SECRET"),
    credentialId: readEnv(env, "SEAL_CSC_CREDENTIAL_ID"),
    password,
    pin: readEnv(env, "SEAL_CSC_PIN"),
    tokenUrl: readEnv(env, "SEAL_CSC_TOKEN_URL") ?? `${base}/oauth2/token`,
    totpSecret,
    username,
    version:
      (versionValue as CscApiVersion | undefined) ?? defaultVersion(base),
  };
}

// --- One-time codes (RFC 6238) ---------------------------------------------

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, ignoring case, spaces and padding. */
function decodeBase32(value: string): Buffer {
  const cleaned = value.replace(/[\s=-]/g, "").toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let buffer = 0;

  for (const character of cleaned) {
    const index = BASE32_ALPHABET.indexOf(character);

    if (index === -1) {
      throw new PdfSealError("SEAL_CSC_TOTP_SECRET is not base32.");
    }

    buffer = (buffer << 5) | index;
    bits += 5;

    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }

  if (bytes.length === 0) {
    throw new PdfSealError("SEAL_CSC_TOTP_SECRET is empty.");
  }

  return Buffer.from(bytes);
}

/** The 6-digit TOTP code (RFC 6238: HMAC-SHA1, 30-second steps) at a time. */
export function totpCode(base32Secret: string, unixMs: number): string {
  const counter = Buffer.alloc(8);

  counter.writeBigUInt64BE(BigInt(Math.floor(unixMs / 1000 / TOTP_STEP_S)));

  const digest = createHmac("sha1", decodeBase32(base32Secret))
    .update(counter)
    .digest();
  // Dynamic truncation (RFC 4226 5.3).
  const offset = digest[digest.length - 1]! & 0x0f;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** TOTP_DIGITS;

  return String(code).padStart(TOTP_DIGITS, "0");
}

// --- The service -------------------------------------------------------------

type CscCredentialInfo = {
  cert?: { certificates?: string[]; status?: string };
  key?: { status?: string };
};

type Answer = { body: Record<string, unknown> | null; status: number };

/** The service's own words about a failure, short, or its status. */
function failureMessage({ body, status }: Answer): string {
  const said = [body?.error_description, body?.message, body?.error].find(
    (value) => typeof value === "string" && value.length > 0,
  ) as string | undefined;

  return (said ?? `answered ${String(status)}`).slice(0, 200);
}

/**
 * Loads the credential from the service and returns an identity that signs
 * through it. Throws CscSealError when the service cannot be used.
 */
export async function createCscSealIdentity(
  config: CscSealConfig,
  options: {
    fetch?: typeof fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<SealIdentity> {
  const fetchFn = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const api = trimSlash(config.apiUrl);
  let host: string;

  try {
    host = new URL(api).host;
  } catch {
    host = api;
  }

  const service = `The signing service at ${host}`;

  async function post(
    url: string,
    what: string,
    payload: { form?: Record<string, string>; json?: unknown },
    bearer?: string,
  ): Promise<Answer> {
    let response: Response;

    try {
      response = await fetchFn(url, {
        body: payload.form
          ? new URLSearchParams(payload.form).toString()
          : JSON.stringify(payload.json ?? {}),
        headers: {
          accept: "application/json",
          "content-type": payload.form
            ? "application/x-www-form-urlencoded"
            : "application/json",
          ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        },
        method: "POST",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new CscSealError(`${service} could not be reached (${what}).`, {
        cause: error,
      });
    }

    const text = await response.text().catch(() => "");
    let body: Record<string, unknown> | null = null;

    try {
      const parsed: unknown = text ? JSON.parse(text) : null;

      body =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
    } catch {
      // Not JSON: reported by status.
    }

    return { body, status: response.status };
  }

  // --- Access token (RFC 6749) ---------------------------------------------

  let token: { expiresAt: number; value: string } | null = null;
  let pendingToken: Promise<string> | null = null;

  async function fetchToken(): Promise<string> {
    const fields: Record<string, string> = {
      client_id: config.clientId,
      grant_type: config.username ? "password" : "client_credentials",
      ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
      ...(config.username && config.password
        ? { password: config.password, username: config.username }
        : {}),
      ...(config.version === "v2" ? { scope: "service" } : {}),
    };
    let answer = await post(config.tokenUrl, "token", { form: fields });

    // RFC 6749 asks for a form, but some services (SSL.com) take only JSON.
    if (
      (answer.status === 400 || answer.status === 415) &&
      typeof answer.body?.access_token !== "string"
    ) {
      answer = await post(config.tokenUrl, "token", { json: fields });
    }

    const accessToken = answer.body?.access_token;

    if (
      answer.status < 200 ||
      answer.status >= 300 ||
      typeof accessToken !== "string" ||
      !accessToken
    ) {
      throw new CscSealError(
        `${service} gave no access token: ${failureMessage(answer)}`,
      );
    }

    const lifetime = Number(answer.body?.expires_in);
    const seconds =
      Number.isFinite(lifetime) && lifetime > 0
        ? lifetime
        : DEFAULT_TOKEN_LIFETIME_S;

    token = {
      expiresAt: now() + Math.max(0, seconds - TOKEN_MARGIN_S) * 1000,
      value: accessToken,
    };

    return accessToken;
  }

  async function accessToken(): Promise<string> {
    if (token && now() < token.expiresAt) {
      return token.value;
    }

    // Seals made at the same moment share one token request.
    pendingToken ??= fetchToken().finally(() => {
      pendingToken = null;
    });

    return pendingToken;
  }

  /** Calls the API with the token, renewing it once if it was refused. */
  async function call<T>(path: string, body: unknown): Promise<T> {
    const url = `${api}/${path}`;
    let answer = await post(url, path, { json: body }, await accessToken());

    if (answer.status === 401) {
      token = null;
      answer = await post(url, path, { json: body }, await accessToken());
    }

    if (answer.status < 200 || answer.status >= 300 || !answer.body) {
      throw new CscSealError(
        `${service} refused ${path}: ${failureMessage(answer)}`,
      );
    }

    return answer.body as T;
  }

  // --- The credential, once ------------------------------------------------

  const clientData = config.clientData ? { clientData: config.clientData } : {};

  async function credentialInfo(credentialID: string) {
    const info = await call<CscCredentialInfo>("credentials/info", {
      authInfo: true,
      certInfo: true,
      certificates: "chain",
      credentialID,
      ...clientData,
    });
    const certificates = (info.cert?.certificates ?? []).map((value) =>
      Buffer.from(value, "base64"),
    );
    const certStatus = info.cert?.status ?? "valid";
    const keyStatus = info.key?.status ?? "enabled";

    return {
      certificates,
      problem:
        certificates.length === 0
          ? "has no certificate"
          : certStatus !== "valid"
            ? `has a certificate that is ${certStatus}`
            : keyStatus !== "enabled"
              ? `has a key that is ${keyStatus}`
              : null,
    };
  }

  let chosen: { certificates: Buffer[]; id: string } | null = null;

  if (config.credentialId) {
    const info = await credentialInfo(config.credentialId);

    if (info.problem) {
      throw new CscSealError(
        `${service}: credential ${config.credentialId} ${info.problem}.`,
      );
    }

    chosen = { certificates: info.certificates, id: config.credentialId };
  } else {
    const list = await call<{ credentialIDs?: unknown }>(
      "credentials/list",
      clientData,
    );
    const ids = Array.isArray(list.credentialIDs)
      ? list.credentialIDs.filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        )
      : [];

    for (const id of ids.slice(0, MAX_CREDENTIALS)) {
      const info = await credentialInfo(id);

      if (!info.problem) {
        chosen = { certificates: info.certificates, id };
        break;
      }
    }

    if (!chosen) {
      throw new CscSealError(
        `${service} has no valid credential with an enabled key for this account.`,
      );
    }
  }

  const credentialID = chosen.id;
  let certificateChainPem: string[];
  let ec: boolean;

  try {
    certificateChainPem = chosen.certificates.map((der) =>
      new X509Certificate(der).toString(),
    );
    ec = hasEcKey(parseCertificate(chosen.certificates[0]!));
  } catch (error) {
    throw new CscSealError(
      `${service} sent a certificate that is unreadable.`,
      {
        cause: error,
      },
    );
  }

  // --- Each seal -------------------------------------------------------------

  // A one-time code is good for one use (RFC 6238 5.2), and a finished
  // envelope seals two PDFs within seconds. So each authorization takes the
  // code of a later 30-second step than the last one, waiting for it when it
  // has to. The queue keeps seals made at the same moment in order.
  let lastStep = -1;
  let codeQueue: Promise<unknown> = Promise.resolve();

  function nextCode(secret: string): Promise<string> {
    const code = codeQueue.then(async () => {
      let step = Math.floor(now() / 1000 / TOTP_STEP_S);

      if (step <= lastStep) {
        await sleep((lastStep + 1) * TOTP_STEP_S * 1000 - now() + 50);
        step = Math.floor(now() / 1000 / TOTP_STEP_S);
      }

      lastStep = step;

      return totpCode(secret, now());
    });

    codeQueue = code.catch(() => undefined);

    return code;
  }

  async function sign(signedAttributes: Uint8Array): Promise<Uint8Array> {
    const hash = createHash("sha256").update(signedAttributes).digest("base64");
    const secrets = {
      ...(config.pin ? { PIN: config.pin } : {}),
      ...(config.totpSecret ? { OTP: await nextCode(config.totpSecret) } : {}),
    };
    const v2 = config.version === "v2";
    const authorized = await call<{ SAD?: unknown }>("credentials/authorize", {
      credentialID,
      numSignatures: 1,
      ...(v2
        ? { hashAlgorithmOID: CMS_OIDS.sha256, hashes: [hash] }
        : { hash: [hash] }),
      ...secrets,
      ...clientData,
    });

    if (typeof authorized.SAD !== "string" || !authorized.SAD) {
      throw new CscSealError(`${service} did not authorize the seal.`);
    }

    const signed = await call<{ signatures?: unknown }>(
      "signatures/signHash",
      v2
        ? {
            credentialID,
            hashAlgorithmOID: CMS_OIDS.sha256,
            hashes: [hash],
            operationMode: "S",
            SAD: authorized.SAD,
            signAlgo: ec ? CMS_OIDS.ecdsaSha256 : CMS_OIDS.rsaEncryption,
          }
        : {
            credentialID,
            hash: [hash],
            SAD: authorized.SAD,
            signAlgo: ec ? CMS_OIDS.ecdsaSha256 : CMS_OIDS.sha256WithRsa,
          },
    );
    const value = Array.isArray(signed.signatures)
      ? signed.signatures[0]
      : undefined;

    if (typeof value !== "string" || !value) {
      throw new CscSealError(`${service} returned no signature.`);
    }

    return new Uint8Array(Buffer.from(value, "base64"));
  }

  return { certificateChainPem, signer: { sign } };
}
