import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { parseCertificate } from "./pdf-ltv.ts";
import { buildCadesSignature, requestDocumentTimestamp } from "./pdf-seal.ts";
import { startTestPki, type TestPki } from "./pki-test-support.ts";
import {
  addSignatureTimestamp,
  certificateMeetsLevel,
  checkSignerSignature,
  qualifiedSignatureLaw,
  SignerSignatureError,
} from "./signer-cms.ts";

// Qualified signatures under Swiss law (ZertES): the certificate has to be
// qualified under Swiss law, and the signature needs a Swiss qualified time
// stamp (Art. 14 para. 2bis of the Swiss Code of Obligations).

const content = Buffer.from("the revision's signed bytes");
const digest = createHash("sha256").update(content).digest();

async function withPki(body: (pki: TestPki) => Promise<void>) {
  const pki = await startTestPki();

  try {
    await body(pki);
  } finally {
    await pki.close();
  }
}

function signers(pki: TestPki) {
  return {
    eu: pki.issueSigner({ commonName: "Alice Example", qualified: true }),
    ordinary: pki.issueSigner({ commonName: "Alice Example" }),
    other: pki.issueSigner({
      commonName: "Alice Example",
      legislation: ["GB"],
      qualified: true,
    }),
    swiss: pki.issueSigner({
      commonName: "Alice Example",
      legislation: ["CH"],
      qualified: true,
    }),
  };
}

test("a certificate is qualified under EU law, Swiss law, or neither", async () => {
  await withPki(async (pki) => {
    const { eu, ordinary, other, swiss } = signers(pki);

    assert.deepEqual(parseCertificate(swiss.certificate).qcLegislation, ["CH"]);
    assert.deepEqual(parseCertificate(eu.certificate).qcLegislation, []);

    assert.equal(qualifiedSignatureLaw(parseCertificate(eu.certificate)), "eu");
    assert.equal(
      qualifiedSignatureLaw(parseCertificate(swiss.certificate)),
      "ch",
    );
    assert.equal(
      qualifiedSignatureLaw(parseCertificate(other.certificate)),
      null,
    );
    assert.equal(
      qualifiedSignatureLaw(parseCertificate(ordinary.certificate)),
      null,
    );

    const meets = (certificate: Buffer) =>
      (["advanced", "qualified", "qualified_ch"] as const).filter((level) =>
        certificateMeetsLevel(parseCertificate(certificate), level),
      );

    assert.deepEqual(meets(eu.certificate), ["advanced", "qualified"]);
    assert.deepEqual(meets(swiss.certificate), ["advanced", "qualified_ch"]);
    assert.deepEqual(meets(other.certificate), ["advanced"]);
    assert.deepEqual(meets(ordinary.certificate), ["advanced"]);
  });
});

test("a Swiss qualified envelope takes only a Swiss qualified certificate, and an EU one only an EU one", async () => {
  await withPki(async (pki) => {
    const { eu, ordinary, swiss } = signers(pki);
    const cms = async (signer: typeof eu) =>
      Buffer.from(await buildCadesSignature(content, signer));

    const checked = checkSignerSignature(await cms(swiss), digest, {
      level: "qualified_ch",
    });

    assert.equal(checked.qualified, true);
    assert.equal(checked.qualifiedLaw, "ch");

    assert.throws(
      () =>
        checkSignerSignature(Buffer.from("x"), digest, {
          level: "qualified_ch",
        }),
      SignerSignatureError,
    );
    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(eu), digest, { level: "qualified_ch" }),
      /not a Swiss qualified certificate for electronic signatures \(ZertES\)/,
    );
    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(ordinary), digest, {
          level: "qualified_ch",
        }),
      /not a Swiss qualified certificate/,
    );
    // A Swiss certificate on an EU envelope says what to do instead.
    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(swiss), digest, { level: "qualified" }),
      /qualified under Swiss law \(ZertES\), not EU law \(eIDAS\)/,
    );
  });
});

test("a Swiss qualified time stamp is told apart from other time stamps", async () => {
  await withPki(async (pki) => {
    const { swiss } = signers(pki);
    const plain = Buffer.from(await buildCadesSignature(content, swiss));
    const stampedAs = async (
      kind: TestPki["state"]["timestampKind"],
    ): Promise<Buffer> => {
      pki.state.timestampKind = kind;

      return addSignatureTimestamp(plain, (imprint) =>
        requestDocumentTimestamp(imprint, pki.timestampUrl),
      );
    };
    const check = (cms: Buffer) =>
      checkSignerSignature(cms, digest, { level: "qualified_ch" });

    assert.equal(check(plain).timestamped, false);
    assert.equal(check(plain).timestampedSwissQualified, false);

    // A Swiss qualified certificate that is not for time-stamping, such as
    // a person's own, makes a time stamp, but not a Swiss qualified one.
    for (const kind of [
      "plain",
      "eu-tstinfo",
      "swiss-not-for-timestamps",
    ] as const) {
      const cms = await stampedAs(kind);

      assert.equal(check(cms).timestamped, true, kind);
      assert.equal(check(cms).timestampedSwissQualified, false, kind);
    }

    // Swisscom marks the TSTInfo; SwissSign's time-stamping unit has a
    // Swiss qualified certificate.
    for (const kind of ["swiss-tstinfo", "swiss-certificate"] as const) {
      const cms = await stampedAs(kind);

      assert.equal(check(cms).timestamped, true, kind);
      assert.equal(check(cms).timestampedSwissQualified, true, kind);
    }
  });
});

test("a Swiss qualified time stamp replaces any other, and is kept once there", async () => {
  await withPki(async (pki) => {
    const { swiss } = signers(pki);
    const plain = Buffer.from(await buildCadesSignature(content, swiss));
    const timestampCount = (cms: Buffer) =>
      cms.toString("latin1").split(
        // The timeStampToken attribute's OID, as DER.
        Buffer.from("060b2a864886f70d010910020e", "hex").toString("latin1"),
      ).length - 1;
    const swissStamp = (cms: Buffer) =>
      addSignatureTimestamp(
        cms,
        (imprint) => requestDocumentTimestamp(imprint, pki.timestampUrl),
        { swissQualified: true },
      );
    const check = (cms: Buffer) =>
      checkSignerSignature(cms, digest, { level: "qualified_ch" });

    // The provider's ordinary time stamp checks out, so without
    // swissQualified it is kept.
    pki.state.timestampKind = "plain";

    const providerStamped = await addSignatureTimestamp(plain, (imprint) =>
      requestDocumentTimestamp(imprint, pki.timestampUrl),
    );

    assert.deepEqual(
      await addSignatureTimestamp(providerStamped, () => {
        throw new Error("A good timestamp is not replaced.");
      }),
      providerStamped,
    );

    // With swissQualified it is replaced by a Swiss one, and only that one
    // is left.
    pki.state.timestampKind = "swiss-tstinfo";

    const stamped = await swissStamp(providerStamped);

    assert.equal(check(stamped).timestampedSwissQualified, true);
    assert.equal(timestampCount(stamped), 1);

    // A Swiss one is kept as it is.
    const requests = pki.state.timestampRequests;

    assert.deepEqual(await swissStamp(stamped), stamped);
    assert.equal(pki.state.timestampRequests, requests);

    // What a service that is not Swiss qualified sends is added, but does
    // not count: the caller refuses the signature then (see
    // addSwissQualifiedTimestamp in provider-signing.ts).
    pki.state.timestampKind = "plain";
    assert.equal(
      check(await swissStamp(plain)).timestampedSwissQualified,
      false,
    );
  });
});
