import {
  createHmac,
  createPrivateKey,
  generateKeyPairSync,
  privateEncrypt,
  randomBytes,
  sign,
} from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

import forge from "node-forge";

import {
  algorithm,
  children,
  der,
  elementBytes,
  encode,
  readTlv,
  TAG,
} from "./der.ts";
import { CMS_OIDS, ecdsaSignatureAsDer } from "./signer-cms.ts";

// A stand-in for a certificate authority's cloud signing service, for the
// tests of sealing with a key it holds. It speaks the Cloud Signature
// Consortium API as SSL.com eSigner does (v1 field names, at .../csc/v0) or
// as a v2 service does, and keeps to what the seal client uses: a token,
// the credential and its certificates, an authorization for one hash, and a
// signature of exactly that hash.
//
// Only for tests. Nothing here is careful about anything but shape.

export const CSC_SEAL_CLIENT = {
  id: "seal-client",
  password: "account-password",
  secret: "client-secret",
  username: "seal-operator",
};

export const CSC_SEAL_CREDENTIAL_ID = "seal-credential";
const OTHER_CREDENTIAL_ID = "disabled-credential";

export type CscSealKey = {
  /** The seal certificate first, then the CA's, DER. */
  chain: Buffer[];
  privateKeyPem: string;
};

export type CscSealStandInOptions = {
  key: CscSealKey;
  /** Which field names the service expects. */
  version: "v1" | "v2";
  /** Only lists the credential when the request carries this clientData. */
  clientData?: string;
  /** The service answers EC signatures as raw r and s, not DER. */
  ecRawSignatures?: boolean;
  /** The token endpoint answers 415 to a form, as some services do. */
  jsonOnly?: boolean;
  /** Lists a credential with a disabled key before the usable one. */
  otherCredentialFirst?: boolean;
  /** The PIN authorize must carry. */
  pin?: string;
  /** A base32 secret: authorize must carry the current six-digit code. */
  totpSecret?: string;
  /** Refuses a code that was already used, as RFC 6238 5.2 recommends. */
  oneUseCodes?: boolean;
  /** Seconds a token lasts, as the token endpoint says. */
  tokenLifetime?: number;
};

type TokenRequest = {
  contentType: string;
  fields: Record<string, string>;
};

export type CscSealStandIn = {
  /** The API base URL, as SEAL_CSC_API_URL takes it. */
  apiUrl: string;
  close: () => Promise<void>;
  /** Makes every token issued so far invalid: the next call answers 401. */
  expireTokens: () => void;
  state: {
    authorizeCalls: number;
    /** Authorizes the next request for some other hash than the one sent. */
    bindWrongHash: boolean;
    /** What credentials/info says about the certificate and the key. */
    certStatus: string;
    keyStatus: string;
    lastAuthorize: Record<string, unknown> | null;
    lastCredentialsInfo: Record<string, unknown> | null;
    lastCredentialsList: Record<string, unknown> | null;
    lastSignHash: Record<string, unknown> | null;
    /** Every token request, in order. */
    tokenRequests: TokenRequest[];
    /** Signs with a key that is not the certificate's, as a broken service might. */
    signWithWrongKey: boolean;
    /** Signing requests refused (wrong SAD, hash, algorithm or fields). */
    refusedSignatures: number;
    signCalls: number;
    /** Calls answered 401 because their token was unknown or expired. */
    rejectedTokens: number;
    tokensIssued: number;
  };
  /** A token endpoint apart from the API, as SSL.com has. */
  tokenUrl: string;
};

// --- TOTP, kept apart from the client's own so each checks the other ----

function base32Decode(text: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;

  for (const character of text.replace(/[\s=]/g, "").toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(character);
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

function totpAt(secret: string, unixMs: number): string {
  const counter = Buffer.alloc(8);

  counter.writeBigUInt64BE(BigInt(Math.floor(unixMs / 30_000)));

  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;

  return String(code).padStart(6, "0");
}

// --- ECDSA over P-256 of a hash already made -----------------------------
//
// Node signs data, hashing it first; a signing service signs the hash it
// is sent. So the stand-in does the curve arithmetic itself.

const P256 = {
  gx: BigInt(
    "0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296",
  ),
  gy: BigInt(
    "0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5",
  ),
  n: BigInt(
    "0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
  ),
  p: BigInt(
    "0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
  ),
};

type Point = { x: bigint; y: bigint } | null;

function mod(value: bigint, modulus: bigint): bigint {
  const result = value % modulus;

  return result < BigInt(0) ? result + modulus : result;
}

function inverse(value: bigint, modulus: bigint): bigint {
  let [a, b, x, y] = [mod(value, modulus), modulus, BigInt(1), BigInt(0)];

  while (a !== BigInt(0)) {
    const quotient = b / a;

    [a, b] = [b - quotient * a, a];
    [x, y] = [y - quotient * x, x];
  }

  return mod(y, modulus);
}

function addPoints(left: Point, right: Point): Point {
  if (!left) return right;
  if (!right) return left;

  const { p } = P256;

  if (left.x === right.x && mod(left.y + right.y, p) === BigInt(0)) {
    return null;
  }

  const slope =
    left.x === right.x
      ? mod(
          (BigInt(3) * left.x * left.x - BigInt(3)) *
            inverse(BigInt(2) * left.y, p),
          p,
        )
      : mod((right.y - left.y) * inverse(right.x - left.x, p), p);
  const x = mod(slope * slope - left.x - right.x, p);

  return { x, y: mod(slope * (left.x - x) - left.y, p) };
}

function multiply(scalar: bigint, point: Point): Point {
  let result: Point = null;
  let addend = point;

  for (let rest = scalar; rest > BigInt(0); rest >>= BigInt(1)) {
    if (rest & BigInt(1)) {
      result = addPoints(result, addend);
    }

    addend = addPoints(addend, addend);
  }

  return result;
}

function bigintOf(bytes: Buffer): bigint {
  return BigInt(`0x${bytes.toString("hex") || "0"}`);
}

function bytesOf(value: bigint): Buffer {
  return Buffer.from(value.toString(16).padStart(64, "0"), "hex");
}

/** An ECDSA signature of a SHA-256 hash, as raw r and s. */
function signHashP256(privateKeyPem: string, hash: Buffer): Buffer {
  const jwk = createPrivateKey(privateKeyPem).export({ format: "jwk" });
  const d = bigintOf(Buffer.from(jwk.d!, "base64url"));
  const z = bigintOf(hash);
  const { n } = P256;

  for (;;) {
    const k = mod(bigintOf(randomBytes(32)), n);
    const point = multiply(k, { x: P256.gx, y: P256.gy });

    if (k === BigInt(0) || !point) continue;

    const r = mod(point.x, n);
    const s = mod(inverse(k, n) * (z + r * d), n);

    if (r !== BigInt(0) && s !== BigInt(0)) {
      return Buffer.concat([bytesOf(r), bytesOf(s)]);
    }
  }
}

const SHA256_DIGEST_INFO = Buffer.from(
  "3031300d060960864801650304020105000420",
  "hex",
);

function isEcKey(privateKeyPem: string): boolean {
  return createPrivateKey(privateKeyPem).asymmetricKeyType === "ec";
}

// --- An EC seal certificate ----------------------------------------------

/**
 * A seal certificate for a P-256 key, issued by a small CA of its own (not
 * the test PKI's, whose key it keeps to itself). forge only makes RSA
 * certificates, so it makes one for a stand-in RSA key and the EC key is
 * put in its place before the CA signs.
 */
export function issueEcSealKey(): CscSealKey & { caCertificate: Buffer } {
  const rsa = () =>
    generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { format: "pem", type: "pkcs8" },
      publicKeyEncoding: { format: "pem", type: "spki" },
    });
  const caKeys = rsa();
  const placeholder = rsa();
  const ec = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
    privateKeyEncoding: { format: "pem", type: "pkcs8" },
    publicKeyEncoding: { format: "der", type: "spki" },
  });
  const notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const caSubject = [
    { name: "commonName", value: "Test EC Seal CA" },
    { name: "organizationName", value: "Harbour & Finch Test CA" },
  ];
  const ca = forge.pki.createCertificate();

  ca.serialNumber = "01";
  ca.publicKey = forge.pki.publicKeyFromPem(caKeys.publicKey);
  ca.validity.notBefore = notBefore;
  ca.validity.notAfter = notAfter;
  ca.setSubject(caSubject);
  ca.setIssuer(caSubject);
  ca.setExtensions([
    { cA: true, critical: true, name: "basicConstraints" },
    { critical: true, cRLSign: true, keyCertSign: true, name: "keyUsage" },
  ]);
  ca.sign(
    forge.pki.privateKeyFromPem(caKeys.privateKey),
    forge.md.sha256.create(),
  );

  const leaf = forge.pki.createCertificate();

  leaf.serialNumber = "5001";
  leaf.publicKey = forge.pki.publicKeyFromPem(placeholder.publicKey);
  leaf.validity.notBefore = notBefore;
  leaf.validity.notAfter = notAfter;
  leaf.setSubject([
    { name: "commonName", value: "Harbour & Finch EC document seal" },
    { name: "organizationName", value: "Harbour & Finch" },
  ]);
  leaf.setIssuer(caSubject);
  leaf.setExtensions([
    { cA: false, critical: true, name: "basicConstraints" },
    {
      critical: true,
      digitalSignature: true,
      name: "keyUsage",
      nonRepudiation: true,
    },
  ]);
  // The signature algorithm in the TBS, set by sign(); signed again below.
  leaf.sign(
    forge.pki.privateKeyFromPem(caKeys.privateKey),
    forge.md.sha256.create(),
  );

  const tbsWithRsa = Buffer.from(
    forge.asn1
      .toDer(
        (
          forge.pki as unknown as {
            getTBSCertificate: (
              certificate: forge.pki.Certificate,
            ) => forge.asn1.Asn1;
          }
        ).getTBSCertificate(leaf),
      )
      .getBytes(),
    "binary",
  );
  // TBSCertificate { [0] version, serial, signature, issuer, validity,
  //                  subject, subjectPublicKeyInfo, [3] extensions }
  const fields = children(tbsWithRsa, readTlv(tbsWithRsa)).map((field) =>
    elementBytes(tbsWithRsa, field),
  );

  fields[6] = Buffer.from(ec.publicKey);

  const tbs = der.sequence(...fields);
  const certificate = der.sequence(
    tbs,
    algorithm(CMS_OIDS.sha256WithRsa),
    encode(
      TAG.bitString,
      Buffer.from([0]),
      sign("sha256", tbs, caKeys.privateKey),
    ),
  );
  const caCertificate = Buffer.from(
    forge.asn1.toDer(forge.pki.certificateToAsn1(ca)).getBytes(),
    "binary",
  );

  return {
    caCertificate,
    chain: [certificate, caCertificate],
    privateKeyPem: ec.privateKey,
  };
}

// --- The service -----------------------------------------------------------

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks).toString("utf8");
}

function json(response: ServerResponse, status: number, body: unknown) {
  response
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify(body));
}

function refuse(response: ServerResponse, status: number, description: string) {
  json(response, status, {
    error: "invalid_request",
    error_description: description,
  });
}

export async function startCscSealStandIn(
  options: CscSealStandInOptions,
): Promise<CscSealStandIn> {
  const { key, version } = options;
  const ec = isEcKey(key.privateKeyPem);
  const apiPath = version === "v1" ? "/csc/v0" : "/csc/v2";
  const state: CscSealStandIn["state"] = {
    authorizeCalls: 0,
    bindWrongHash: false,
    certStatus: "valid",
    keyStatus: "enabled",
    lastAuthorize: null,
    lastCredentialsInfo: null,
    lastCredentialsList: null,
    lastSignHash: null,
    refusedSignatures: 0,
    rejectedTokens: 0,
    signCalls: 0,
    signWithWrongKey: false,
    tokenRequests: [],
    tokensIssued: 0,
  };
  const tokens = new Map<string, number>();
  const grants = new Map<string, { credentialId: string; hash: string }>();
  const usedCodes = new Set<string>();
  let otherKey: string | null = null;
  const wrongRsaKey = () =>
    (otherKey ??= generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { format: "pem", type: "pkcs8" },
      publicKeyEncoding: { format: "pem", type: "spki" },
    }).privateKey);
  const server = createServer((request, response) => {
    void handle(request, response).catch(() => {
      response.writeHead(500).end();
    });
  });

  function issueToken(
    response: ServerResponse,
    contentType: string,
    fields: Record<string, string>,
  ) {
    state.tokenRequests.push({ contentType, fields });

    const grant = fields.grant_type;
    const passwordGrant =
      grant === "password" &&
      fields.username === CSC_SEAL_CLIENT.username &&
      fields.password === CSC_SEAL_CLIENT.password;

    if (
      fields.client_id !== CSC_SEAL_CLIENT.id ||
      (fields.client_secret !== undefined &&
        fields.client_secret !== CSC_SEAL_CLIENT.secret) ||
      !(passwordGrant || grant === "client_credentials")
    ) {
      json(response, 400, {
        error: "invalid_grant",
        error_description: "Unknown client or account",
      });
      return;
    }

    const token = randomBytes(16).toString("hex");
    const lifetime = options.tokenLifetime ?? 3600;

    tokens.set(token, Date.now() + lifetime * 1000);
    state.tokensIssued += 1;
    json(response, 200, {
      access_token: token,
      expires_in: lifetime,
      token_type: "Bearer",
    });
  }

  function credentialInfo(id: string) {
    const usable = id === CSC_SEAL_CREDENTIAL_ID;

    return {
      authMode: "explicit",
      cert: {
        certificates: key.chain.map((item) => item.toString("base64")),
        status: usable ? state.certStatus : "valid",
      },
      key: {
        algo: [ec ? CMS_OIDS.ecPublicKey : CMS_OIDS.rsaEncryption],
        len: ec ? 256 : 2048,
        status: usable ? state.keyStatus : "disabled",
      },
      multisign: 1,
      OTP: options.totpSecret ? { presence: "true" } : undefined,
      PIN: options.pin ? { presence: "true" } : undefined,
    };
  }

  function signatureOf(hash: Buffer): Buffer {
    if (!ec) {
      return privateEncrypt(
        state.signWithWrongKey ? wrongRsaKey() : key.privateKeyPem,
        Buffer.concat([SHA256_DIGEST_INFO, hash]),
      );
    }

    const raw = signHashP256(key.privateKeyPem, hash);

    return options.ecRawSignatures ? raw : ecdsaSignatureAsDer(raw);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://stand-in");
    const body = request.method === "POST" ? await readBody(request) : "";
    const contentType = (request.headers["content-type"] ?? "").split(";")[0]!;

    if (url.pathname.endsWith("/oauth2/token")) {
      if (contentType === "application/x-www-form-urlencoded") {
        if (options.jsonOnly) {
          state.tokenRequests.push({
            contentType,
            fields: Object.fromEntries(new URLSearchParams(body)),
          });
          json(response, 415, { error: "unsupported_media_type" });
          return;
        }

        issueToken(
          response,
          contentType,
          Object.fromEntries(new URLSearchParams(body)),
        );
        return;
      }

      if (contentType === "application/json") {
        issueToken(
          response,
          contentType,
          JSON.parse(body) as Record<string, string>,
        );
        return;
      }

      json(response, 415, { error: "unsupported_media_type" });
      return;
    }

    if (!url.pathname.startsWith(`${apiPath}/`)) {
      response.writeHead(404).end();
      return;
    }

    const bearer = (request.headers.authorization ?? "").replace(
      /^Bearer /,
      "",
    );
    const expiry = tokens.get(bearer);

    if (expiry === undefined || expiry < Date.now()) {
      state.rejectedTokens += 1;
      json(response, 401, {
        error: "invalid_token",
        error_description: "The access token is not valid",
      });
      return;
    }

    if (contentType !== "application/json") {
      refuse(response, 400, "Expected JSON");
      return;
    }

    const input = JSON.parse(body || "{}") as Record<string, unknown>;
    const method = url.pathname.slice(apiPath.length + 1);

    if (method === "credentials/list") {
      state.lastCredentialsList = input;

      const listed =
        options.clientData === undefined ||
        input.clientData === options.clientData;

      json(response, 200, {
        credentialIDs: listed
          ? [
              ...(options.otherCredentialFirst ? [OTHER_CREDENTIAL_ID] : []),
              CSC_SEAL_CREDENTIAL_ID,
            ]
          : [],
      });
      return;
    }

    if (method === "credentials/info") {
      state.lastCredentialsInfo = input;

      const id = input.credentialID;

      if (
        id !== CSC_SEAL_CREDENTIAL_ID &&
        !(options.otherCredentialFirst && id === OTHER_CREDENTIAL_ID)
      ) {
        refuse(response, 400, "Unknown credential");
        return;
      }

      json(response, 200, credentialInfo(id));
      return;
    }

    if (method === "credentials/authorize") {
      state.authorizeCalls += 1;
      state.lastAuthorize = input;

      const hashes = version === "v1" ? input.hash : input.hashes;
      const wrongField = version === "v1" ? "hashes" : "hash";

      if (
        input.credentialID !== CSC_SEAL_CREDENTIAL_ID ||
        input.numSignatures !== 1 ||
        !Array.isArray(hashes) ||
        hashes.length !== 1 ||
        typeof hashes[0] !== "string" ||
        wrongField in input ||
        (version === "v2" && input.hashAlgorithmOID !== CMS_OIDS.sha256)
      ) {
        refuse(response, 400, "Bad authorization request");
        return;
      }

      if (options.pin !== undefined && input.PIN !== options.pin) {
        refuse(response, 400, "Invalid PIN");
        return;
      }

      if (options.totpSecret !== undefined) {
        const now = Date.now();
        const accepted = [now - 30_000, now, now + 30_000].map((time) =>
          totpAt(options.totpSecret!, time),
        );

        if (typeof input.OTP !== "string" || !accepted.includes(input.OTP)) {
          refuse(response, 400, "Invalid OTP");
          return;
        }

        if (options.oneUseCodes && usedCodes.has(input.OTP)) {
          refuse(response, 400, "OTP already used");
          return;
        }

        usedCodes.add(input.OTP);
      }

      const sad = randomBytes(16).toString("hex");
      const hash = state.bindWrongHash
        ? randomBytes(32).toString("base64")
        : hashes[0];

      grants.set(sad, { credentialId: CSC_SEAL_CREDENTIAL_ID, hash });
      json(response, 200, { expiresIn: 300, SAD: sad });
      return;
    }

    if (method === "signatures/signHash") {
      state.signCalls += 1;
      state.lastSignHash = input;

      const hashes = version === "v1" ? input.hash : input.hashes;
      const grant = grants.get(String(input.SAD));
      const expectedAlgorithm = ec
        ? CMS_OIDS.ecdsaSha256
        : version === "v1"
          ? CMS_OIDS.sha256WithRsa
          : CMS_OIDS.rsaEncryption;

      // A SAD works once, for the one hash it was given for.
      grants.delete(String(input.SAD));

      if (
        !grant ||
        !Array.isArray(hashes) ||
        hashes.length !== 1 ||
        hashes[0] !== grant.hash ||
        input.credentialID !== grant.credentialId ||
        input.signAlgo !== expectedAlgorithm ||
        (version === "v2" && input.hashAlgorithmOID !== CMS_OIDS.sha256)
      ) {
        state.refusedSignatures += 1;
        refuse(
          response,
          400,
          "The SAD does not authorize a signature of this hash",
        );
        return;
      }

      json(response, 200, {
        signatures: [
          signatureOf(Buffer.from(hashes[0] as string, "base64")).toString(
            "base64",
          ),
        ],
      });
      return;
    }

    response.writeHead(404).end();
  }

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const address = server.address();
  const base = `http://127.0.0.1:${String(typeof address === "object" && address ? address.port : 0)}`;

  return {
    apiUrl: `${base}${apiPath}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
    expireTokens: () => tokens.clear(),
    state,
    tokenUrl: `${base}/oauth2/token`,
  };
}
