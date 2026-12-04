import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, verify, X509Certificate } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { PDFDocument, StandardFonts } from "pdf-lib";

import {
  children,
  contentBytes,
  elementBytes,
  readOid,
  readTlv,
  type Tlv,
} from "./der.ts";
import {
  CSC_SEAL_CLIENT,
  CSC_SEAL_CREDENTIAL_ID,
  issueEcSealKey,
  startCscSealStandIn,
  type CscSealKey,
  type CscSealStandIn,
  type CscSealStandInOptions,
} from "./csc-seal-test-support.ts";
import { createValidationFetch } from "./pdf-ltv.ts";
import {
  buildCadesSignature,
  PdfSealError,
  type SealIdentity,
} from "./pdf-seal.ts";
import { startTestPki, type TestPki } from "./pki-test-support.ts";
import {
  createCscSealIdentity,
  cscSealConfigFromEnv,
  totpCode,
  type CscSealConfig,
} from "./seal-csc.ts";
import {
  getSealIdentity,
  resetSealIdentityCache,
  sealForTheLongTerm,
} from "./seal-identity.ts";
import { CMS_OIDS } from "./signer-cms.ts";

const run = promisify(execFile);
const localFetch = createValidationFetch({ allowPrivateAddresses: true });
const content = new Uint8Array(Buffer.from("the finished document"));

// --- Helpers -----------------------------------------------------------------

/** The test CA's seal certificate and key, as the CSC service holds them. */
function sealKeyOf(pki: TestPki): CscSealKey {
  return {
    chain: [pki.sealCertificate, pki.caCertificate],
    privateKeyPem: pki.seal.privateKeyPem!,
  };
}

async function withStandIn(
  options: Partial<CscSealStandInOptions> & { version: "v1" | "v2" },
  body: (standIn: CscSealStandIn, pki: TestPki) => Promise<void>,
) {
  const pki = await startTestPki();
  const standIn = await startCscSealStandIn({
    key: sealKeyOf(pki),
    ...options,
  });

  try {
    await body(standIn, pki);
  } finally {
    await standIn.close();
    await pki.close();
  }
}

function configFor(
  standIn: CscSealStandIn,
  version: "v1" | "v2",
  overrides: Partial<CscSealConfig> = {},
): CscSealConfig {
  return {
    apiUrl: standIn.apiUrl,
    clientId: CSC_SEAL_CLIENT.id,
    clientSecret: CSC_SEAL_CLIENT.secret,
    tokenUrl: `${standIn.apiUrl}/oauth2/token`,
    version,
    ...overrides,
  };
}

type CheckedCms = {
  certificates: Buffer[];
  signatureAlgorithm: Buffer;
  signatureAlgorithmOid: string;
};

/**
 * Checks a CMS signature as a reader would, without forge (which reads only
 * RSA keys): the message digest matches the content, and the signature over
 * the signed attributes verifies with the signing certificate's key.
 */
function checkCms(cms: Uint8Array, signed: Uint8Array): CheckedCms {
  const bytes = Buffer.from(cms);
  // ContentInfo { contentType, [0] SignedData }
  const signedData = children(
    bytes,
    children(bytes, children(bytes, readTlv(bytes))[1]!)[0]!,
  );
  const certificates = children(bytes, signedData[3]!).map((item) =>
    elementBytes(bytes, item),
  );
  const signerInfo = children(
    bytes,
    children(bytes, signedData[signedData.length - 1]!)[0]!,
  );
  // SignerInfo { version, sid, digestAlgorithm, [0] signedAttrs,
  //              signatureAlgorithm, signature, [1] unsignedAttrs? }
  const signedAttributes = elementBytes(bytes, signerInfo[3]!);
  const algorithmTlv = signerInfo[4]!;
  const signature = contentBytes(bytes, signerInfo[5]!);
  const digestAttribute = children(bytes, signerInfo[3]!).find(
    (item: Tlv) =>
      readOid(bytes, children(bytes, item)[0]!) === CMS_OIDS.messageDigest,
  )!;
  const digest = contentBytes(
    bytes,
    children(bytes, children(bytes, digestAttribute)[1]!)[0]!,
  );

  assert.deepEqual(digest, createHash("sha256").update(signed).digest());

  // The signature covers the attributes encoded as a SET.
  const asSet = Buffer.from(signedAttributes);

  asSet[0] = 0x31;
  assert.ok(
    verify(
      "sha256",
      asSet,
      new X509Certificate(certificates[0]!).publicKey,
      signature,
    ),
    "the seal's signature verifies with its certificate",
  );

  return {
    certificates,
    signatureAlgorithm: elementBytes(bytes, algorithmTlv),
    signatureAlgorithmOid: readOid(bytes, children(bytes, algorithmTlv)[0]!),
  };
}

async function makePdf(): Promise<PDFDocument> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);

  page.drawText("Signed agreement", {
    font: await pdf.embedFont(StandardFonts.Helvetica),
    x: 72,
    y: 700,
  });

  return pdf;
}

/** The seal (the first signature) of a PDF and the bytes it covers. */
function sealOfPdf(sealed: Uint8Array): { cms: Buffer; signed: Buffer } {
  const text = Buffer.from(sealed).toString("latin1");
  const match = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(
    text,
  );

  assert.ok(match, "the PDF has a signature");

  const [a, b, c, d] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const slot = Buffer.from(text.slice(a + b + 1, c - 1), "hex");
  const tlv = readTlv(slot);

  return {
    cms: slot.subarray(0, tlv.end),
    signed: Buffer.concat([
      Buffer.from(sealed.subarray(a, a + b)),
      Buffer.from(sealed.subarray(c, c + d)),
    ]),
  };
}

async function hasPdfsig(): Promise<boolean> {
  try {
    await run("pdfsig", ["-v"]);
    return true;
  } catch {
    return false;
  }
}

async function pdfsigReport(sealed: Uint8Array): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "csc-seal-"));

  try {
    const file = path.join(directory, "sealed.pdf");

    await writeFile(file, sealed);

    // pdfsig exits with an error when any signature is not checked, such
    // as the archive timestamp it cannot read; the report still says what
    // it found about the seal.
    return (
      await run("pdfsig", ["-nocert", file]).catch(
        (error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }),
      )
    ).stdout;
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}

// --- One-time codes ----------------------------------------------------------

test("one-time codes match the RFC 6238 test vectors", () => {
  // The SHA-1 secret "12345678901234567890", in base32.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

  assert.equal(totpCode(secret, 59_000), "287082");
  assert.equal(totpCode(secret, 1_111_111_109_000), "081804");
  assert.equal(totpCode(secret, 1_234_567_890_000), "005924");
  // Lower case and spaces, as authenticator apps show secrets.
  assert.equal(
    totpCode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq", 59_000),
    "287082",
  );
});

// --- Settings ----------------------------------------------------------------

test("without SEAL_CSC_API_URL there is no remote seal", () => {
  assert.equal(cscSealConfigFromEnv({}), null);
  assert.equal(cscSealConfigFromEnv({ SEAL_CSC_CLIENT_ID: "client" }), null);
});

test("the remote seal's settings are read from the environment", () => {
  const sslCom = cscSealConfigFromEnv({
    SEAL_CSC_API_URL: "https://cs-try.ssl.com/csc/v0",
    SEAL_CSC_CLIENT_DATA: "DS_ESEAL",
    SEAL_CSC_CLIENT_ID: "client",
    SEAL_CSC_CLIENT_SECRET: "secret",
    SEAL_CSC_CREDENTIAL_ID: "credential",
    SEAL_CSC_PASSWORD: "password",
    SEAL_CSC_PIN: "1234",
    SEAL_CSC_TOKEN_URL: "https://login.ssl.com/oauth2/token",
    SEAL_CSC_TOTP_SECRET: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    SEAL_CSC_USERNAME: "operator",
  });

  assert.deepEqual(sslCom, {
    apiUrl: "https://cs-try.ssl.com/csc/v0",
    clientData: "DS_ESEAL",
    clientId: "client",
    clientSecret: "secret",
    credentialId: "credential",
    password: "password",
    pin: "1234",
    tokenUrl: "https://login.ssl.com/oauth2/token",
    totpSecret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    username: "operator",
    version: "v1",
  });

  const v2 = cscSealConfigFromEnv({
    SEAL_CSC_API_URL: "https://tsp.example/csc/v2",
    SEAL_CSC_CLIENT_ID: "client",
  });

  assert.equal(v2?.version, "v2");
  assert.equal(v2?.tokenUrl, "https://tsp.example/csc/v2/oauth2/token");
  assert.equal(v2?.username, undefined);
  assert.equal(
    cscSealConfigFromEnv({
      SEAL_CSC_API_URL: "https://tsp.example/csc/v1/",
      SEAL_CSC_CLIENT_ID: "client",
    })?.version,
    "v1",
  );
  assert.equal(
    cscSealConfigFromEnv({
      SEAL_CSC_API_URL: "https://tsp.example/csc/v0",
      SEAL_CSC_API_VERSION: "v2",
      SEAL_CSC_CLIENT_ID: "client",
    })?.version,
    "v2",
  );
});

test("incomplete remote seal settings are refused", () => {
  const base = { SEAL_CSC_API_URL: "https://tsp.example/csc/v2" };

  assert.throws(() => cscSealConfigFromEnv(base), /SEAL_CSC_CLIENT_ID/);
  assert.throws(
    () =>
      cscSealConfigFromEnv({
        ...base,
        SEAL_CSC_CLIENT_ID: "client",
        SEAL_CSC_USERNAME: "operator",
      }),
    /SEAL_CSC_PASSWORD/,
  );
  assert.throws(
    () =>
      cscSealConfigFromEnv({
        ...base,
        SEAL_CSC_CLIENT_ID: "client",
        SEAL_CSC_PASSWORD: "password",
      }),
    /SEAL_CSC_USERNAME/,
  );
  assert.throws(
    () =>
      cscSealConfigFromEnv({
        ...base,
        SEAL_CSC_API_VERSION: "v3",
        SEAL_CSC_CLIENT_ID: "client",
      }),
    /SEAL_CSC_API_VERSION/,
  );
  assert.throws(
    () =>
      cscSealConfigFromEnv({
        ...base,
        SEAL_CSC_CLIENT_ID: "client",
        SEAL_CSC_TOTP_SECRET: "not base32!",
      }),
    /SEAL_CSC_TOTP_SECRET/,
  );
});

test("a PKCS#12 bundle and a remote seal cannot both be set", async () => {
  resetSealIdentityCache();

  try {
    await assert.rejects(
      getSealIdentity({
        database: {} as never,
        env: {
          SEAL_CSC_API_URL: "https://tsp.example/csc/v2",
          SEAL_CSC_CLIENT_ID: "client",
          SEAL_P12_BASE64: "AAAA",
        },
      }),
      (error: unknown) =>
        error instanceof PdfSealError &&
        /SEAL_P12_BASE64/.test(error.message) &&
        /SEAL_CSC_API_URL/.test(error.message),
    );
  } finally {
    resetSealIdentityCache();
  }
});

// --- The two dialects --------------------------------------------------------

test("an SSL.com-style v1 service seals: password grant as JSON, clientData, v1 fields", async () => {
  await withStandIn(
    { clientData: "DS_ESEAL", jsonOnly: true, version: "v1" },
    async (standIn, pki) => {
      const identity = await createCscSealIdentity(
        configFor(standIn, "v1", {
          clientData: "DS_ESEAL",
          clientSecret: CSC_SEAL_CLIENT.secret,
          password: CSC_SEAL_CLIENT.password,
          tokenUrl: standIn.tokenUrl,
          username: CSC_SEAL_CLIENT.username,
        }),
      );

      assert.equal(identity.privateKeyPem, undefined);
      assert.equal(identity.certificateChainPem.length, 2);
      assert.deepEqual(
        new X509Certificate(identity.certificateChainPem[0]!).raw,
        pki.sealCertificate,
      );

      const checked = checkCms(
        await buildCadesSignature(content, identity),
        content,
      );

      assert.equal(checked.signatureAlgorithmOid, CMS_OIDS.sha256WithRsa);
      assert.deepEqual(checked.certificates[0], pki.sealCertificate);

      // The form was refused (415), then the same fields went as JSON.
      const [form, asJson] = standIn.state.tokenRequests;

      assert.equal(form?.contentType, "application/x-www-form-urlencoded");
      assert.equal(asJson?.contentType, "application/json");
      assert.deepEqual(asJson?.fields, form?.fields);
      assert.equal(asJson?.fields.grant_type, "password");
      assert.equal(asJson?.fields.username, CSC_SEAL_CLIENT.username);
      assert.equal(asJson?.fields.scope, undefined);

      assert.equal(standIn.state.lastCredentialsList?.clientData, "DS_ESEAL");
      assert.equal(standIn.state.lastCredentialsInfo?.clientData, "DS_ESEAL");
      assert.equal(standIn.state.lastCredentialsInfo?.certificates, "chain");
      assert.equal(standIn.state.lastCredentialsInfo?.certInfo, true);
      assert.equal(standIn.state.lastCredentialsInfo?.authInfo, true);

      const authorize = standIn.state.lastAuthorize!;

      assert.equal(authorize.credentialID, CSC_SEAL_CREDENTIAL_ID);
      assert.equal(authorize.numSignatures, 1);
      assert.ok(Array.isArray(authorize.hash));
      assert.equal("hashes" in authorize, false);
      assert.equal("hashAlgorithmOID" in authorize, false);

      const signHash = standIn.state.lastSignHash!;

      assert.equal(signHash.signAlgo, CMS_OIDS.sha256WithRsa);
      assert.equal("operationMode" in signHash, false);
      assert.equal(standIn.state.signCalls, 1);
      assert.equal(standIn.state.refusedSignatures, 0);
    },
  );
});

test("a v2 service seals: client credentials as a form, scope service, v2 fields", async () => {
  await withStandIn({ version: "v2" }, async (standIn) => {
    const identity = await createCscSealIdentity(configFor(standIn, "v2"));
    const checked = checkCms(
      await buildCadesSignature(content, identity),
      content,
    );

    assert.equal(checked.signatureAlgorithmOid, CMS_OIDS.sha256WithRsa);

    const [request, ...more] = standIn.state.tokenRequests;

    assert.equal(more.length, 0);
    assert.equal(request?.contentType, "application/x-www-form-urlencoded");
    assert.deepEqual(request?.fields, {
      client_id: CSC_SEAL_CLIENT.id,
      client_secret: CSC_SEAL_CLIENT.secret,
      grant_type: "client_credentials",
      scope: "service",
    });

    const authorize = standIn.state.lastAuthorize!;

    assert.ok(Array.isArray(authorize.hashes));
    assert.equal(authorize.hashAlgorithmOID, CMS_OIDS.sha256);
    assert.equal("hash" in authorize, false);
    assert.equal(standIn.state.lastSignHash?.signAlgo, CMS_OIDS.rsaEncryption);
    assert.equal(standIn.state.lastSignHash?.operationMode, "S");
  });
});

test("without a credential named, the first usable one is taken", async () => {
  await withStandIn(
    { otherCredentialFirst: true, version: "v2" },
    async (standIn) => {
      const identity = await createCscSealIdentity(configFor(standIn, "v2"));

      await buildCadesSignature(content, identity);
      assert.equal(
        standIn.state.lastAuthorize?.credentialID,
        CSC_SEAL_CREDENTIAL_ID,
      );
    },
  );
});

test("a named credential with a revoked certificate or a disabled key is refused", async () => {
  await withStandIn({ version: "v1" }, async (standIn) => {
    const config = configFor(standIn, "v1", {
      credentialId: CSC_SEAL_CREDENTIAL_ID,
    });

    standIn.state.certStatus = "revoked";
    await assert.rejects(
      createCscSealIdentity(config),
      (error: unknown) =>
        error instanceof PdfSealError && /revoked/.test(error.message),
    );

    standIn.state.certStatus = "valid";
    standIn.state.keyStatus = "disabled";
    await assert.rejects(
      createCscSealIdentity(config),
      (error: unknown) =>
        error instanceof PdfSealError && /disabled/.test(error.message),
    );

    standIn.state.keyStatus = "enabled";
    await createCscSealIdentity(config);
    // A named credential is read directly, without listing.
    assert.equal(standIn.state.lastCredentialsList, null);
  });
});

// --- Tokens ------------------------------------------------------------------

test("the token is kept until it is about to expire, and renewed after a 401", async () => {
  await withStandIn({ tokenLifetime: 600, version: "v2" }, async (standIn) => {
    let clock = Date.now();
    const identity = await createCscSealIdentity(configFor(standIn, "v2"), {
      now: () => clock,
    });

    await buildCadesSignature(content, identity);
    await buildCadesSignature(content, identity);
    assert.equal(standIn.state.tokensIssued, 1);

    // Within a minute of the 600 s the service gave: a new token first.
    clock += 541_000;
    await buildCadesSignature(content, identity);
    assert.equal(standIn.state.tokensIssued, 2);
    assert.equal(standIn.state.rejectedTokens, 0);

    // The service forgets its tokens: the call is refused once, then
    // made again with a new token.
    standIn.expireTokens();
    checkCms(await buildCadesSignature(content, identity), content);
    assert.equal(standIn.state.rejectedTokens, 1);
    assert.equal(standIn.state.tokensIssued, 3);
    assert.equal(standIn.state.signCalls, 4);
  });
});

// --- PIN, one-time codes and refusals ----------------------------------------

test("the PIN and a fresh one-time code go with each authorization", async () => {
  const totpSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

  await withStandIn(
    { pin: "4321", totpSecret, version: "v1" },
    async (standIn) => {
      // The second seal waits for the next code; this clock skips the wait.
      let offset = 0;
      const clock = {
        now: () => Date.now() + offset,
        sleep: async (ms: number) => {
          offset += ms;
        },
      };
      const identity = await createCscSealIdentity(
        configFor(standIn, "v1", { pin: "4321", totpSecret }),
        clock,
      );

      checkCms(await buildCadesSignature(content, identity), content);
      assert.equal(standIn.state.lastAuthorize?.PIN, "4321");
      assert.equal(
        standIn.state.lastAuthorize?.OTP,
        totpCode(totpSecret, clock.now()),
      );
      await buildCadesSignature(content, identity);
      assert.equal(standIn.state.authorizeCalls, 2);

      const wrongPin = await createCscSealIdentity(
        configFor(standIn, "v1", { pin: "0000", totpSecret }),
      );

      await assert.rejects(
        buildCadesSignature(content, wrongPin),
        (error: unknown) =>
          error instanceof PdfSealError && /Invalid PIN/.test(error.message),
      );

      const noCode = await createCscSealIdentity(
        configFor(standIn, "v1", { pin: "4321" }),
      );

      await assert.rejects(
        buildCadesSignature(content, noCode),
        (error: unknown) =>
          error instanceof PdfSealError && /Invalid OTP/.test(error.message),
      );
    },
  );
});

test("each authorization takes a new one-time code, waiting for the next one when it must", async () => {
  const totpSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

  await withStandIn(
    { oneUseCodes: true, totpSecret, version: "v1" },
    async (standIn) => {
      // A clock that the wait moves on, so the test does not take 30 s. The
      // stand-in accepts the code of the step after the real one.
      let offset = 0;
      const waits: number[] = [];
      const identity = await createCscSealIdentity(
        configFor(standIn, "v1", { totpSecret }),
        {
          now: () => Date.now() + offset,
          sleep: async (ms) => {
            waits.push(ms);
            offset += ms;
          },
        },
      );

      checkCms(await buildCadesSignature(content, identity), content);
      const first = standIn.state.lastAuthorize?.OTP;

      checkCms(await buildCadesSignature(content, identity), content);
      const second = standIn.state.lastAuthorize?.OTP;

      assert.notEqual(first, second);
      assert.equal(waits.length, 1);
      assert.ok(waits[0]! > 0 && waits[0]! <= 30_050);
    },
  );
});

test("a signature that does not match the seal certificate is refused", async () => {
  await withStandIn({ version: "v2" }, async (standIn) => {
    const identity = await createCscSealIdentity(configFor(standIn, "v2"));

    standIn.state.signWithWrongKey = true;

    await assert.rejects(
      buildCadesSignature(content, identity),
      (error: unknown) =>
        error instanceof PdfSealError &&
        /does not verify with the seal certificate/.test(error.message),
    );
  });
});

test("a signature the service refuses fails the seal, naming the service and not the secrets", async () => {
  await withStandIn({ version: "v1" }, async (standIn) => {
    const identity = await createCscSealIdentity(
      configFor(standIn, "v1", {
        password: CSC_SEAL_CLIENT.password,
        username: CSC_SEAL_CLIENT.username,
      }),
    );

    standIn.state.bindWrongHash = true;

    await assert.rejects(
      buildCadesSignature(content, identity),
      (error: unknown) => {
        assert.ok(error instanceof PdfSealError);
        assert.match(error.message, new RegExp(new URL(standIn.apiUrl).host));
        assert.match(error.message, /does not authorize a signature/);
        assert.doesNotMatch(error.message, new RegExp(CSC_SEAL_CLIENT.secret));
        assert.doesNotMatch(
          error.message,
          new RegExp(CSC_SEAL_CLIENT.password),
        );
        return true;
      },
    );
    assert.equal(standIn.state.refusedSignatures, 1);
  });
});

test("a refusal while sealing a PDF is not retried without a timestamp", async (t) => {
  t.mock.method(console, "error", () => {});

  await withStandIn({ version: "v2" }, async (standIn, pki) => {
    const identity = await createCscSealIdentity(configFor(standIn, "v2"));

    standIn.state.bindWrongHash = true;

    await assert.rejects(
      sealForTheLongTerm(
        await makePdf(),
        identity,
        {
          name: "Test seal",
          reason: "Testing",
          timestampUrl: pki.timestampUrl,
        },
        { fetch: localFetch },
      ),
      PdfSealError,
    );
    assert.equal(standIn.state.signCalls, 1);
  });
});

test("an unreachable service or a wrong account fails with a seal error", async () => {
  await withStandIn({ version: "v2" }, async (standIn) => {
    await assert.rejects(
      createCscSealIdentity(configFor(standIn, "v2", { clientId: "stranger" })),
      (error: unknown) =>
        error instanceof PdfSealError && /access token/.test(error.message),
    );
  });

  await assert.rejects(
    createCscSealIdentity({
      apiUrl: "http://127.0.0.1:9/csc/v2",
      clientId: "client",
      tokenUrl: "http://127.0.0.1:9/csc/v2/oauth2/token",
      version: "v2",
    }),
    PdfSealError,
  );
});

test("a failed remote identity is not kept, so the next seal tries again", async () => {
  await withStandIn({ version: "v1" }, async (standIn) => {
    const env = {
      SEAL_CSC_API_URL: standIn.apiUrl,
      SEAL_CSC_CLIENT_ID: CSC_SEAL_CLIENT.id,
      SEAL_CSC_CLIENT_SECRET: CSC_SEAL_CLIENT.secret,
    };

    resetSealIdentityCache();

    try {
      standIn.state.keyStatus = "disabled";
      await assert.rejects(
        getSealIdentity({ database: {} as never, env }),
        PdfSealError,
      );

      standIn.state.keyStatus = "enabled";

      const identity = await getSealIdentity({ database: {} as never, env });

      assert.ok(identity.signer);
      assert.equal(
        await getSealIdentity({ database: {} as never, env }),
        identity,
      );
    } finally {
      resetSealIdentityCache();
    }
  });
});

// --- Whole seals -------------------------------------------------------------

test("a PDF sealed through the service shows the CA-issued certificate as signer", async (t) => {
  t.mock.method(console, "warn", () => {});

  await withStandIn({ version: "v1" }, async (standIn, pki) => {
    const identity: SealIdentity = await createCscSealIdentity(
      configFor(standIn, "v1"),
    );
    const sealed = await sealForTheLongTerm(
      await makePdf(),
      identity,
      { name: "Test seal", reason: "Testing", timestampUrl: pki.timestampUrl },
      { fetch: localFetch },
    );
    const { cms, signed } = sealOfPdf(sealed);
    const checked = checkCms(cms, signed);

    assert.deepEqual(checked.certificates[0], pki.sealCertificate);
    assert.ok(pki.state.timestampRequests > 0, "the seal was timestamped");
    // A CA-issued seal gets long-term validation data.
    assert.ok(pki.state.ocspRequests + pki.state.crlFetches > 0);

    if (!(await hasPdfsig())) {
      t.diagnostic("pdfsig is not installed; skipped the poppler check");
      return;
    }

    const report = await pdfsigReport(sealed);

    assert.match(report, /Signature Validation: Signature is Valid\./);
    assert.match(report, /Signature Type: ETSI\.CAdES\.detached/);
    assert.match(
      report,
      /Signer Certificate Common Name: Harbour & Finch document seal/,
    );
  });
});

test("an EC key at the service seals with ECDSA, from raw or DER signatures", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});

  const key = issueEcSealKey();

  for (const ecRawSignatures of [true, false]) {
    for (const version of ["v1", "v2"] as const) {
      const standIn = await startCscSealStandIn({
        ecRawSignatures,
        key,
        version,
      });

      try {
        const identity = await createCscSealIdentity(
          configFor(standIn, version),
        );
        const checked = checkCms(
          await buildCadesSignature(content, identity),
          content,
        );

        assert.equal(checked.signatureAlgorithmOid, CMS_OIDS.ecdsaSha256);
        // ecdsa-with-SHA256 carries no parameters, not even NULL.
        assert.equal(
          checked.signatureAlgorithm.toString("hex"),
          "300a06082a8648ce3d040302",
        );
        assert.equal(
          standIn.state.lastSignHash?.signAlgo,
          CMS_OIDS.ecdsaSha256,
        );
      } finally {
        await standIn.close();
      }
    }
  }

  const standIn = await startCscSealStandIn({
    ecRawSignatures: true,
    key,
    version: "v1",
  });

  try {
    const sealed = await sealForTheLongTerm(
      await makePdf(),
      await createCscSealIdentity(configFor(standIn, "v1")),
      { name: "Test seal", reason: "Testing" },
      { fetch: localFetch },
    );
    const { cms, signed } = sealOfPdf(sealed);

    checkCms(cms, signed);

    if (!(await hasPdfsig())) {
      t.diagnostic("pdfsig is not installed; skipped the poppler check");
      return;
    }

    const report = await pdfsigReport(sealed);

    assert.match(report, /Signature Validation: Signature is Valid\./);
    assert.match(
      report,
      /Signer Certificate Common Name: Harbour & Finch EC document seal/,
    );
  } finally {
    await standIn.close();
  }
});
