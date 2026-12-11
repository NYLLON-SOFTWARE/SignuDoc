import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { startTestPki, type TestPki } from "./pki-test-support.ts";
import {
  followSigner,
  STAND_IN_CLIENT,
  startProviderStandIns,
  type ProviderStandIns,
} from "./signing-provider-test-support.ts";
import {
  configuredSigningProvider,
  createCscProvider,
  createEidEasyProvider,
  cscSignatureAlgorithm,
  SigningProviderError,
  signingProviderById,
  type SigningProvider,
} from "./signing-providers.ts";
import { checkSignerSignature, CMS_OIDS, hasEcKey } from "./signer-cms.ts";
import { swissTimestampServices } from "./swiss-trusted-list.ts";

const RETURN_URL = "https://sign.example.org/api/signing/provider/return";
const digest = createHash("sha256").update("revision bytes").digest();

async function withStandIns(
  body: (standIns: ProviderStandIns, pki: TestPki) => Promise<void>,
) {
  const pki = await startTestPki();
  const signer = pki.issueSigner({
    commonName: "Alice Example",
    qualified: true,
  });
  const standIns = await startProviderStandIns({
    chain: [signer.certificate, pki.caCertificate],
    privateKeyPem: signer.privateKeyPem,
  });

  try {
    await body(standIns, pki);
  } finally {
    await standIns.close();
    await pki.close();
  }
}

/** Runs a provider's whole flow, following each redirect as a browser. */
async function signWith(
  provider: SigningProvider,
  level: "advanced" | "qualified" | "qualified_ch" = "qualified",
) {
  const started = await provider.start({
    contentDigest: digest,
    documentName: "Supply agreement / 2026",
    level,
    returnUrl: RETURN_URL,
    signer: { email: "alice@example.org", name: "Alice Example" },
    state: "session-1",
  });
  let data = started.data;
  let redirectUrl = started.redirectUrl;

  for (let step = 0; step < 4; step += 1) {
    const query = await followSigner(redirectUrl);

    assert.equal(query.get("state"), "session-1");

    const next = await provider.resume({
      contentDigest: digest,
      data,
      query,
      returnUrl: RETURN_URL,
      state: "session-1",
    });

    if (next.kind === "signed") {
      return { cms: next.cms, method: next.method, steps: step + 1 };
    }

    data = next.data;
    redirectUrl = next.redirectUrl;
  }

  throw new Error("Too many steps.");
}

test("eID Easy signs the revision's hash in one redirect", async () => {
  await withStandIns(async (standIns) => {
    const provider = createEidEasyProvider({
      apiUrl: standIns.eidEasyUrl,
      clientId: STAND_IN_CLIENT.id,
      secret: STAND_IN_CLIENT.secret,
    });
    const signed = await signWith(provider);
    const checked = checkSignerSignature(signed.cms, digest, {
      level: "qualified",
    });

    assert.equal(signed.steps, 1);
    assert.equal(signed.method, "smart-id-signature");
    assert.equal(checked.qualified, true);
    assert.match(checked.subject, /Alice Example/);
  });
});

test("a signer who cancels at eID Easy gets no signature", async () => {
  await withStandIns(async (standIns) => {
    standIns.state.signerCancels = true;

    await assert.rejects(
      signWith(
        createEidEasyProvider({
          apiUrl: standIns.eidEasyUrl,
          clientId: STAND_IN_CLIENT.id,
          secret: STAND_IN_CLIENT.secret,
        }),
      ),
      (error: unknown) =>
        error instanceof SigningProviderError &&
        /no signature for this document/.test(error.message),
    );
  });
});

test("wrong eID Easy credentials are reported", async () => {
  await withStandIns(async (standIns) => {
    await assert.rejects(
      createEidEasyProvider({
        apiUrl: standIns.eidEasyUrl,
        clientId: STAND_IN_CLIENT.id,
        secret: "wrong",
      }).start({
        contentDigest: digest,
        documentName: "x",
        level: "advanced",
        returnUrl: RETURN_URL,
        signer: { email: "a@example.org", name: "A" },
        state: "s",
      }),
      /eID Easy failed: Unknown client/,
    );
  });
});

test("a CSC provider signs after the signer chooses a certificate and authorizes the hash", async () => {
  await withStandIns(async (standIns) => {
    const provider = createCscProvider({
      apiUrl: standIns.cscUrl,
      clientId: STAND_IN_CLIENT.id,
      clientSecret: STAND_IN_CLIENT.secret,
      name: "Test QTSP",
    });
    const signed = await signWith(provider);
    const checked = checkSignerSignature(signed.cms, digest, {
      level: "qualified",
    });

    assert.equal(signed.steps, 2);
    assert.equal(checked.qualified, true);
    // The second sign-in authorized one signature of one hash.
    assert.equal(standIns.state.lastAuthorize?.get("scope"), "credential");
    assert.equal(standIns.state.lastAuthorize?.get("numSignatures"), "1");
    assert.equal(standIns.state.refusedHashes, 0);
  });
});

test("for a qualified signature the CSC provider uses the signer's qualified certificate", async () => {
  await withStandIns(async (standIns, pki) => {
    const ordinary = pki.issueSigner({ commonName: "Alice Example" });
    const provider = createCscProvider({
      apiUrl: standIns.cscUrl,
      clientId: STAND_IN_CLIENT.id,
      clientSecret: STAND_IN_CLIENT.secret,
      name: "Test QTSP",
    });

    // Alice also holds an ordinary certificate there, listed first.
    standIns.state.otherCredential = {
      chain: [ordinary.certificate, pki.caCertificate],
      privateKeyPem: ordinary.privateKeyPem,
    };

    const qualified = await signWith(provider, "qualified");

    assert.equal(standIns.state.signedWith, "credential-1");
    assert.equal(
      checkSignerSignature(qualified.cms, digest, { level: "qualified" })
        .qualified,
      true,
    );

    // For an advanced signature the first usable one does.
    const advanced = await signWith(provider, "advanced");

    assert.equal(standIns.state.signedWith, "credential-0");
    assert.equal(
      checkSignerSignature(advanced.cms, digest, { level: "advanced" })
        .qualified,
      false,
    );

    // With only an ordinary certificate there, a qualified signature stops
    // before the signer is asked to authorize anything.
    const onlyOrdinary = await startProviderStandIns({
      chain: [ordinary.certificate, pki.caCertificate],
      privateKeyPem: ordinary.privateKeyPem,
    });

    try {
      await assert.rejects(
        signWith(
          createCscProvider({
            apiUrl: onlyOrdinary.cscUrl,
            clientId: STAND_IN_CLIENT.id,
            clientSecret: STAND_IN_CLIENT.secret,
            name: "Test QTSP",
          }),
        ),
        /Test QTSP has no qualified signing certificate/,
      );
      assert.equal(onlyOrdinary.state.lastAuthorize?.get("scope"), "service");
    } finally {
      await onlyOrdinary.close();
    }
  });
});

test("the CSC provider picks a Swiss or an EU qualified certificate by the envelope's law", async () => {
  await withStandIns(async (standIns, pki) => {
    // Alice holds a Swiss qualified certificate too, listed first, and the
    // EU one from withStandIns second.
    const swiss = pki.issueSigner({
      commonName: "Alice Example",
      legislation: ["CH"],
      qualified: true,
    });
    const provider = createCscProvider({
      apiUrl: standIns.cscUrl,
      clientId: STAND_IN_CLIENT.id,
      clientSecret: STAND_IN_CLIENT.secret,
      name: "Test QTSP",
    });

    standIns.state.otherCredential = {
      chain: [swiss.certificate, pki.caCertificate],
      privateKeyPem: swiss.privateKeyPem,
    };

    const swissSigned = await signWith(provider, "qualified_ch");

    assert.equal(standIns.state.signedWith, "credential-0");
    assert.equal(
      checkSignerSignature(swissSigned.cms, digest, { level: "qualified_ch" })
        .qualifiedLaw,
      "ch",
    );

    const euSigned = await signWith(provider, "qualified");

    assert.equal(standIns.state.signedWith, "credential-1");
    assert.equal(
      checkSignerSignature(euSigned.cms, digest, { level: "qualified" })
        .qualifiedLaw,
      "eu",
    );
  });

  // With only an EU qualified certificate, a Swiss one is not found, and
  // the error says so, so that the signer is not asked to try again with
  // the same certificate. With one that is not qualified at all, neither
  // level finds one.
  const pki = await startTestPki();
  const eu = pki.issueSigner({ commonName: "Alice Example", qualified: true });
  const plain = pki.issueSigner({ commonName: "Alice Example" });
  const onlyEu = await startProviderStandIns({
    chain: [eu.certificate, pki.caCertificate],
    privateKeyPem: eu.privateKeyPem,
  });
  const onlyPlain = await startProviderStandIns({
    chain: [plain.certificate, pki.caCertificate],
    privateKeyPem: plain.privateKeyPem,
  });
  const providerAt = (standIns: ProviderStandIns) =>
    createCscProvider({
      apiUrl: standIns.cscUrl,
      clientId: STAND_IN_CLIENT.id,
      clientSecret: STAND_IN_CLIENT.secret,
      name: "Test QTSP",
    });

  try {
    await assert.rejects(
      signWith(providerAt(onlyEu), "qualified_ch"),
      (error: unknown) =>
        error instanceof SigningProviderError &&
        /Test QTSP has no Swiss qualified \(ZertES\) signing certificate/.test(
          error.message,
        ) &&
        error.problem === "jurisdiction",
    );

    for (const level of ["qualified", "qualified_ch"] as const) {
      await assert.rejects(
        signWith(providerAt(onlyPlain), level),
        (error: unknown) =>
          error instanceof SigningProviderError && error.problem === "level",
        level,
      );
    }
  } finally {
    await onlyEu.close();
    await onlyPlain.close();
    await pki.close();
  }
});

test("the CSC provider signs with an algorithm the credential lists", async () => {
  await withStandIns(async (standIns) => {
    const provider = createCscProvider({
      apiUrl: standIns.cscUrl,
      clientId: STAND_IN_CLIENT.id,
      clientSecret: STAND_IN_CLIENT.secret,
      name: "Test QTSP",
    });
    const rsa = "1.2.840.113549.1.1.1";
    const sha256WithRsa = "1.2.840.113549.1.1.11";
    const pss = "1.2.840.113549.1.1.10";

    // The stand-in refuses any algorithm the credential does not list, as
    // strict providers do; each signature still checks out.
    for (const [listed, expected] of [
      [[rsa], rsa],
      [[rsa, sha256WithRsa], sha256WithRsa],
      [[pss], pss],
      [[pss, rsa], rsa],
    ] as const) {
      standIns.state.keyAlgorithms = [...listed];

      const signed = await signWith(provider);

      assert.equal(standIns.state.lastSignAlgo?.signAlgo, expected);
      assert.equal(
        standIns.state.lastSignAlgo?.signAlgoParams !== undefined,
        expected === pss,
      );
      // The hash is named only beside the bare key algorithm.
      assert.equal(
        standIns.state.lastSignAlgo?.hashAlgorithmOID,
        expected === rsa ? "2.16.840.1.101.3.4.2.1" : undefined,
      );
      assert.equal(
        checkSignerSignature(signed.cms, digest, { level: "qualified" })
          .qualified,
        true,
        listed.join(","),
      );
    }
  });
});

test("the CSC algorithm for an EC key follows what the credential lists", () => {
  const ec = swissTimestampServices({}).find((certificate) =>
    hasEcKey(certificate),
  );

  assert.ok(ec, "the trusted list has EC certificates (DigiCert's)");
  assert.deepEqual(
    [[], [CMS_OIDS.ecdsaSha256], [CMS_OIDS.ecPublicKey]].map((listed) => {
      const { hashAlgorithmOID, signAlgo } = cscSignatureAlgorithm(ec, listed);

      return { hashAlgorithmOID, signAlgo };
    }),
    [
      { hashAlgorithmOID: null, signAlgo: CMS_OIDS.ecdsaSha256 },
      { hashAlgorithmOID: null, signAlgo: CMS_OIDS.ecdsaSha256 },
      { hashAlgorithmOID: CMS_OIDS.sha256, signAlgo: CMS_OIDS.ecPublicKey },
    ],
  );
});

test("the CSC provider passes over an expired certificate, and keeps the level between its steps", async () => {
  await withStandIns(async (standIns, pki) => {
    // An expired qualified certificate listed first, a valid one second.
    const expired = pki.issueSigner({
      commonName: "Alice Example",
      expired: true,
      qualified: true,
    });
    const provider = createCscProvider({
      apiUrl: standIns.cscUrl,
      clientId: STAND_IN_CLIENT.id,
      clientSecret: STAND_IN_CLIENT.secret,
      name: "Test QTSP",
    });

    standIns.state.otherCredential = {
      chain: [expired.certificate, pki.caCertificate],
      privateKeyPem: expired.privateKeyPem,
    };

    await signWith(provider, "qualified");
    assert.equal(standIns.state.signedWith, "credential-1");

    const started = await provider.start({
      contentDigest: digest,
      documentName: "Supply agreement",
      level: "qualified",
      returnUrl: RETURN_URL,
      signer: { email: "alice@example.org", name: "Alice Example" },
      state: "session-1",
    });
    const next = await provider.resume({
      contentDigest: digest,
      data: started.data,
      query: await followSigner(started.redirectUrl),
      returnUrl: RETURN_URL,
      state: "session-1",
    });

    assert.equal(next.kind, "redirect");
    assert.equal(next.kind === "redirect" && next.data.level, "qualified");
  });
});

test("eID Easy offers only methods of the level the envelope asks for", async () => {
  await withStandIns(async (standIns) => {
    const prepared = async (
      level: "advanced" | "qualified" | "qualified_ch",
      lists: {
        allowedMethods?: string[] | null;
        swissAllowedMethods?: string[] | null;
      } = {},
    ) => {
      await createEidEasyProvider({
        apiUrl: standIns.eidEasyUrl,
        clientId: STAND_IN_CLIENT.id,
        secret: STAND_IN_CLIENT.secret,
        ...lists,
      }).start({
        contentDigest: digest,
        documentName: "Supply agreement",
        level,
        returnUrl: RETURN_URL,
        signer: { email: "alice@example.org", name: "Alice Example" },
        state: "session-1",
      });

      const body = standIns.state.lastPrepare!;

      return {
        levels: body.allowed_signature_levels,
        methods: body.allowed_methods,
      };
    };

    assert.deepEqual(await prepared("advanced"), {
      levels: ["advanced", "qualified"],
      methods: undefined,
    });
    assert.deepEqual(await prepared("qualified"), {
      levels: ["qualified"],
      methods: undefined,
    });

    const lists = {
      allowedMethods: ["smart-id-signature"],
      swissAllowedMethods: ["swiss-com-qes-signature"],
    };

    assert.deepEqual(await prepared("qualified", lists), {
      levels: ["qualified"],
      methods: ["smart-id-signature"],
    });
    assert.deepEqual(await prepared("qualified_ch", lists), {
      levels: ["qualified"],
      methods: ["swiss-com-qes-signature"],
    });
    // Without a Swiss list, the general one applies to Swiss envelopes too.
    assert.deepEqual(
      await prepared("qualified_ch", { allowedMethods: ["a", "b"] }),
      { levels: ["qualified"], methods: ["a", "b"] },
    );
  });
});

test("a signer who cancels at the CSC provider is told where it stopped", async () => {
  await withStandIns(async (standIns) => {
    standIns.state.signerCancels = true;

    await assert.rejects(
      signWith(
        createCscProvider({
          apiUrl: standIns.cscUrl,
          clientId: STAND_IN_CLIENT.id,
          clientSecret: STAND_IN_CLIENT.secret,
          name: "Test QTSP",
        }),
      ),
      /Signing at Test QTSP did not finish \(The user cancelled\)/,
    );
  });
});

test("the provider comes from the environment", () => {
  assert.equal(configuredSigningProvider({}), null);
  assert.equal(
    configuredSigningProvider({
      EIDEASY_CLIENT_ID: "id",
      EIDEASY_SECRET: "secret",
    })?.id,
    "eideasy",
  );

  const both = {
    CSC_API_URL: "https://qtsp.example/csc/v2",
    CSC_CLIENT_ID: "id",
    CSC_CLIENT_SECRET: "secret",
    CSC_PROVIDER_NAME: "Example QTSP",
    EIDEASY_CLIENT_ID: "id",
    EIDEASY_SECRET: "secret",
    SIGNING_PROVIDER: "csc",
  };

  assert.equal(configuredSigningProvider(both)?.name, "Example QTSP");
  // An envelope sent with the other provider can still finish.
  assert.equal(signingProviderById("eideasy", both)?.id, "eideasy");
  assert.equal(signingProviderById("csc", {}), null);
});
