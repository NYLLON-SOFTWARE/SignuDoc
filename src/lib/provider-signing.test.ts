import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";

import type { DbPool } from "./db/connection.ts";
import {
  addSwissQualifiedTimestamp,
  completedProviderReturnRedirectPath,
  ProviderSigningError,
  resumeProviderSigning,
} from "./provider-signing.ts";
import { parseCertificate } from "./services/pdf-ltv.ts";
import { buildCadesSignature } from "./services/pdf-seal.ts";
import { startTestPki } from "./services/pki-test-support.ts";
import { encryptPrivateKey, secretKeyFor } from "./services/seal-identity.ts";
import { SignerSignatureError } from "./services/signer-cms.ts";
import type { StorageService } from "./services/storage.ts";

const TEST_ENV = {
  APP_URL: "https://sign.example.test",
  AUTH_SECRET: "test-auth-secret-for-provider-signing-unit-tests-0123456789",
};

function createUnusedStorage(): StorageService {
  const fail = (method: string) => () => {
    throw new Error(`storageService.${method} must not be called`);
  };

  return {
    deleteObject: fail("deleteObject"),
    getObject: fail("getObject"),
    getObjectStream: fail("getObjectStream"),
    headObject: fail("headObject"),
    putObject: fail("putObject"),
  };
}

function sealTestSecret(token: string): string {
  return encryptPrivateKey(
    JSON.stringify({
      providerData: { docId: "doc-123" },
      submission: { clientTimezoneOffsetMinutes: 0, fields: [] },
      token,
    }),
    secretKeyFor("signudoc/provider-session/v1", TEST_ENV),
  );
}

function makeSessionRow(overrides: Record<string, unknown> = {}) {
  return {
    baseSha256: null,
    contentDigest: "a".repeat(64),
    envelopeId: "env-1",
    envelopeStatus: "completed",
    envelopeTitle: "Provider return agreement",
    expiresAt: Math.floor(Date.now() / 1000) + 1800,
    id: "session-completed-1",
    level: "qualified",
    provider: "eideasy",
    revisionKey: "revisions/env-1/session-completed-1.pdf",
    secretData: "",
    signerName: "Quinn Qualified",
    state: "completed",
    submittedAt: Math.floor(Date.now() / 1000) - 60,
    ...overrides,
  };
}

test("revisiting a completed provider session with cleared secrets confirms completion without side effects", async () => {
  for (const [provider, envelopeStatus] of [
    ["eideasy", "completed"],
    ["csc", "sent"],
  ] as const) {
    const queries: string[] = [];
    const database = {
      query: async (sql: string) => {
        queries.push(sql.replace(/\s+/g, " ").trim());
        return {
          rowCount: 1,
          rows: [
            makeSessionRow({
              envelopeStatus,
              provider,
              secretData: "",
              state: "completed",
            }),
          ],
        };
      },
    } as unknown as DbPool;

    let verifiedMethodsCalled = false;

    for (let visit = 0; visit < 3; visit += 1) {
      const result = await resumeProviderSigning(
        "session-completed-1",
        new URLSearchParams("state=session-completed-1&code=spent-code"),
        {
          database,
          env: TEST_ENV,
          storageService: createUnusedStorage(),
          verifiedMethodsFor: () => {
            verifiedMethodsCalled = true;
            return [];
          },
        },
      );

      assert.deepEqual(result, {
        redirectPath: "/sign/completed/done?title=Provider+return+agreement",
      });
    }

    assert.equal(verifiedMethodsCalled, false);
    assert.equal(queries.length, 3);
    assert.ok(queries.every((sql) => sql.startsWith("SELECT ")));
  }
});

test("revisiting a completed provider session after voiding or declining reflects the envelope status", async () => {
  for (const envelopeStatus of ["voided", "declined"] as const) {
    const database = {
      query: async () => ({
        rowCount: 1,
        rows: [
          makeSessionRow({
            envelopeStatus,
            envelopeTitle: "Confidential Agreement",
            secretData: "",
            state: "completed",
          }),
        ],
      }),
    } as unknown as DbPool;

    const result = await resumeProviderSigning(
      "session-completed-1",
      new URLSearchParams("state=session-completed-1"),
      {
        database,
        env: TEST_ENV,
        storageService: createUnusedStorage(),
        verifiedMethodsFor: () => [],
      },
    );

    assert.deepEqual(result, {
      redirectPath: `/sign/completed/done?status=${envelopeStatus}`,
    });
  }
});

test("losing the claim race to a return that just completed redirects to the done page", async () => {
  const queries: string[] = [];
  const database = {
    query: async (sql: string) => {
      const normalized = sql.replace(/\s+/g, " ").trim();
      queries.push(normalized);

      if (queries.length === 1) {
        return {
          rowCount: 1,
          rows: [
            makeSessionRow({
              envelopeStatus: "sent",
              secretData: sealTestSecret("signer-token-race"),
              state: "pending",
            }),
          ],
        };
      }

      if (normalized.startsWith("UPDATE provider_signing_sessions")) {
        return { rowCount: 0, rows: [] };
      }

      return {
        rowCount: 1,
        rows: [
          {
            envelopeStatus: "completed",
            envelopeTitle: "Provider return agreement",
            state: "completed",
          },
        ],
      };
    },
  } as unknown as DbPool;

  const result = await resumeProviderSigning(
    "session-race-1",
    new URLSearchParams("state=session-race-1"),
    {
      database,
      env: TEST_ENV,
      storageService: createUnusedStorage(),
      verifiedMethodsFor: () => [],
    },
  );

  assert.deepEqual(result, {
    redirectPath: "/sign/completed/done?title=Provider+return+agreement",
  });
  assert.equal(queries.length, 3);
});

test("losing the claim race while another return is still signing rejects with expired and keeps the token", async () => {
  let step = 0;
  const database = {
    query: async (sql: string) => {
      step += 1;

      if (step === 1) {
        return {
          rowCount: 1,
          rows: [
            makeSessionRow({
              envelopeStatus: "sent",
              secretData: sealTestSecret("signer-token-inflight"),
              state: "pending",
            }),
          ],
        };
      }

      if (sql.includes("UPDATE provider_signing_sessions")) {
        return { rowCount: 0, rows: [] };
      }

      return {
        rowCount: 1,
        rows: [
          {
            envelopeStatus: "sent",
            envelopeTitle: "Provider return agreement",
            state: "signing",
          },
        ],
      };
    },
  } as unknown as DbPool;

  await assert.rejects(
    resumeProviderSigning(
      "session-inflight-1",
      new URLSearchParams("state=session-inflight-1"),
      {
        database,
        env: TEST_ENV,
        storageService: createUnusedStorage(),
        verifiedMethodsFor: () => [],
      },
    ),
    (error: unknown) =>
      error instanceof ProviderSigningError &&
      error.problem === "expired" &&
      error.token === "signer-token-inflight",
  );
});

test("unknown states and failed sessions reject without a token or envelope details", async () => {
  const unknownDb = {
    query: async () => ({ rowCount: 0, rows: [] }),
  } as unknown as DbPool;

  await assert.rejects(
    resumeProviderSigning(
      "unknown-session",
      new URLSearchParams("state=unknown-session"),
      {
        database: unknownDb,
        env: TEST_ENV,
        storageService: createUnusedStorage(),
        verifiedMethodsFor: () => [],
      },
    ),
    (error: unknown) =>
      error instanceof ProviderSigningError &&
      error.problem === "expired" &&
      error.token === null,
  );

  const failedDb = {
    query: async () => ({
      rowCount: 1,
      rows: [
        makeSessionRow({
          envelopeTitle: "Top Secret Merger",
          secretData: "",
          state: "failed",
        }),
      ],
    }),
  } as unknown as DbPool;

  await assert.rejects(
    resumeProviderSigning(
      "failed-session",
      new URLSearchParams("state=failed-session"),
      {
        database: failedDb,
        env: TEST_ENV,
        storageService: createUnusedStorage(),
        verifiedMethodsFor: () => [],
      },
    ),
    (error: unknown) =>
      error instanceof ProviderSigningError &&
      error.problem === "expired" &&
      error.token === null &&
      !error.message.includes("Top Secret Merger"),
  );
});

test("completedProviderReturnRedirectPath encodes special characters in titles", () => {
  assert.equal(
    completedProviderReturnRedirectPath({
      envelopeStatus: "completed",
      envelopeTitle: 'Q&A "Agreement" #1',
    }),
    "/sign/completed/done?title=Q%26A+%22Agreement%22+%231",
  );
});

test("a Swiss qualified time stamp that cannot be had says whether to try again", async () => {
  const pki = await startTestPki();
  let status = 503;
  const server = createServer((_request, response) => {
    response.writeHead(status).end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const address = server.address();
  const url = `http://127.0.0.1:${String(typeof address === "object" && address ? address.port : 0)}/tsa`;

  try {
    const content = Buffer.from("the revision's signed bytes");
    const contentDigest = createHash("sha256").update(content).digest();
    const cms = Buffer.from(
      await buildCadesSignature(
        content,
        pki.issueSigner({
          commonName: "Alice Example",
          legislation: ["CH"],
          qualified: true,
        }),
      ),
    );
    const services = pki.swissTimestampServices.map((certificate) =>
      parseCertificate(certificate),
    );
    const stamp = (timestampUrl: string | null) =>
      addSwissQualifiedTimestamp(cms, contentDigest, {
        has: false,
        services,
        timestampUrl,
      });
    const refused =
      (message: RegExp, transient = false) =>
      (error: unknown) =>
        error instanceof SignerSignatureError &&
        error.name === "SwissTimestampError" &&
        (error as SignerSignatureError & { transient: boolean }).transient ===
          transient &&
        message.test(error.message);

    // Already there: kept as it is, and no service is asked.
    assert.equal(
      await addSwissQualifiedTimestamp(cms, contentDigest, {
        has: true,
        services,
        timestampUrl: null,
      }),
      cms,
    );

    await assert.rejects(stamp(null), refused(/ZERTES_TIMESTAMP_URL/));

    // A server error may pass; a refused account will not.
    await assert.rejects(stamp(url), refused(/answered 503\. Try again/, true));
    status = 401;
    await assert.rejects(
      stamp(url),
      refused(/answered 401\. Check ZERTES_TIMESTAMP_URL and its account/),
    );

    // A time stamp that is not Swiss qualified, even one that says it is:
    // its unit is not on the Swiss trusted list.
    for (const kind of ["plain", "swiss-tstinfo"] as const) {
      pki.state.timestampKind = kind;
      await assert.rejects(
        stamp(pki.timestampUrl),
        refused(
          /not from a qualified time-stamping service on the Swiss trusted list/,
        ),
      );
    }

    // One from a listed service is added.
    pki.state.timestampKind = "swiss-issued";
    assert.notEqual(await stamp(pki.timestampUrl), cms);
  } finally {
    server.close();
    await pki.close();
  }
});
