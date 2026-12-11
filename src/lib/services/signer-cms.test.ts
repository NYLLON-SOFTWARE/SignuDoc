import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  children,
  contextTag,
  der,
  elementBytes,
  encode,
  readOid,
  readTlv,
} from "./der.ts";
import { parseCertificate } from "./pdf-ltv.ts";
import { buildCadesSignature, requestDocumentTimestamp } from "./pdf-seal.ts";
import { startTestPki, type TestPki } from "./pki-test-support.ts";
import {
  addSignatureTimestamp,
  certificateMeetsLevel,
  checkSignerSignature,
  CMS_OIDS,
  isSwissQualifiedTimestampToken,
  qualifiedSignatureLaw,
  SignerCertificateLevelError,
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

/** The stand-in Swiss trusted list's time-stamping services. */
function listed(pki: TestPki) {
  return pki.swissTimestampServices.map((certificate) =>
    parseCertificate(certificate),
  );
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

test("a QcCClegislation statement that names no readable country makes a certificate neither EU nor Swiss", async () => {
  await withPki(async (pki) => {
    const law = (
      legislation: string[],
      moreLegislation?: string[] | "missing",
    ) => {
      const certificate = parseCertificate(
        pki.issueSigner({
          commonName: "Alice Example",
          legislation,
          moreLegislation,
          qualified: true,
        }).certificate,
      );

      return {
        countries: certificate.qcLegislation,
        law: qualifiedSignatureLaw(certificate),
      };
    };

    // EN 319 412-5 forbids the statement in an EU qualified certificate, so
    // an empty one, or one with a country that is not a country code, is
    // not taken for EU.
    assert.deepEqual(law([]), { countries: [], law: null });
    assert.deepEqual(law(["C1"]), { countries: [], law: null });
    assert.deepEqual(law(["CH", "C1"]), { countries: [], law: null });
    // So does an unreadable second statement beside a readable one.
    assert.deepEqual(law(["CH"], ["C1"]), { countries: [], law: null });
    assert.deepEqual(law(["CH"], []), { countries: [], law: null });
    assert.deepEqual(law(["CH"], "missing"), { countries: [], law: null });
    assert.deepEqual(law(["CH"], ["CH"]), { countries: ["CH"], law: "ch" });
    // Case does not count, and a country named twice is one.
    assert.deepEqual(law(["ch", "CH"]), { countries: ["CH"], law: "ch" });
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
    // The other law's certificate says what to send with instead, and is
    // marked as such, so the signer is not asked to sign again with it.
    const refusal = (otherLaw: boolean, message: RegExp) => (error: unknown) =>
      error instanceof SignerCertificateLevelError &&
      error.otherLaw === otherLaw &&
      message.test(error.message);

    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(eu), digest, { level: "qualified_ch" }),
      refusal(
        true,
        /qualified under EU law \(eIDAS\), not Swiss law \(ZertES\)/,
      ),
    );
    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(swiss), digest, { level: "qualified" }),
      refusal(
        true,
        /qualified under Swiss law \(ZertES\), not EU law \(eIDAS\)/,
      ),
    );
    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(ordinary), digest, {
          level: "qualified_ch",
        }),
      refusal(false, /not a Swiss qualified certificate/),
    );
    await assert.rejects(
      async () =>
        checkSignerSignature(await cms(ordinary), digest, {
          level: "qualified",
        }),
      refusal(false, /not a qualified certificate/),
    );
  });
});

test("a Swiss qualified time stamp is one from a service on the Swiss trusted list", async () => {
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
      checkSignerSignature(cms, digest, {
        level: "qualified_ch",
        swissTimestampServices: listed(pki),
      });

    assert.equal(check(plain).timestamped, false);
    assert.equal(check(plain).timestampedSwissQualified, false);
    assert.equal(check(plain).timestamp, null);

    // The unit's own certificate on the list (DigiCert's), or issued by a
    // CA on it (Swisscom's, SwissSign's).
    for (const kind of ["swiss-certificate", "swiss-issued"] as const) {
      const checked = check(await stampedAs(kind));

      assert.equal(checked.timestamped, true, kind);
      assert.equal(checked.timestampedSwissQualified, true, kind);
      assert.match(checked.timestamp?.authority ?? "", /Test ZertES TSA Unit/);
    }

    // Time stamps that check out but are not Swiss qualified: an unlisted
    // unit, even one that marks its TSTInfo qualified under Swiss law, and
    // a certificate from a listed CA that is not for time-stamping.
    for (const kind of [
      "plain",
      "eu-tstinfo",
      "swiss-tstinfo",
      "swiss-not-for-timestamps",
    ] as const) {
      const checked = check(await stampedAs(kind));

      assert.equal(checked.timestamped, true, kind);
      assert.equal(checked.timestampedSwissQualified, false, kind);
    }

    // Time stamps that do not check out at all: dated ahead, or not naming
    // the certificate that made them (RFC 3161 signing-certificate).
    for (const kind of ["swiss-future", "swiss-unnamed"] as const) {
      const checked = check(await stampedAs(kind));

      assert.equal(checked.timestamped, false, kind);
      assert.equal(checked.timestampedSwissQualified, false, kind);
    }

    // The real Swiss trusted list does not name the test units.
    assert.equal(
      checkSignerSignature(await stampedAs("swiss-issued"), digest, {
        level: "qualified_ch",
      }).timestampedSwissQualified,
      false,
    );
  });
});

test("an archive timestamp is told apart as Swiss qualified for the digest it covers", async () => {
  await withPki(async (pki) => {
    const services = listed(pki);
    const covered = createHash("sha256").update("the whole file").digest();
    const tokenFrom = (kind: TestPki["state"]["timestampKind"]) =>
      requestDocumentTimestamp(covered, `${pki.timestampUrl}?kind=${kind}`);

    assert.equal(
      isSwissQualifiedTimestampToken(await tokenFrom("swiss-issued"), covered, {
        services,
      }),
      true,
    );
    // The digest is used as given, not hashed again.
    assert.equal(
      isSwissQualifiedTimestampToken(
        await tokenFrom("swiss-issued"),
        createHash("sha256").update(covered).digest(),
        { services },
      ),
      false,
    );
    assert.equal(
      isSwissQualifiedTimestampToken(await tokenFrom("plain"), covered, {
        services,
      }),
      false,
    );
    assert.equal(
      isSwissQualifiedTimestampToken(
        await tokenFrom("swiss-tstinfo"),
        covered,
        {
          services,
        },
      ),
      false,
    );
  });
});

/**
 * The CMS with each token in an unsigned attribute of its own, as RFC 5652
 * allows: the same attribute type more than once.
 */
function withSeparateTimestamps(cms: Buffer, tokens: Buffer[]): Buffer {
  const signedData = children(cms, children(cms, readTlv(cms))[1]!)[0]!;
  const parts = children(cms, signedData);
  const signerInfo = children(cms, parts[parts.length - 1]!)[0]!;
  const fields = children(cms, signerInfo).filter(
    (field) => field.tag !== contextTag(1),
  );
  const unsigned = encode(
    contextTag(1),
    ...tokens.map((token) =>
      der.sequence(der.oid(CMS_OIDS.timeStampToken), der.set(token)),
    ),
  );

  return der.sequence(
    der.oid(CMS_OIDS.signedData),
    encode(
      contextTag(0),
      der.sequence(
        ...parts.slice(0, -1).map((part) => elementBytes(cms, part)),
        der.set(
          der.sequence(
            ...fields.map((field) => elementBytes(cms, field)),
            unsigned,
          ),
        ),
      ),
    ),
  );
}

test("a signature may carry its timestamps in separate attributes", async () => {
  await withPki(async (pki) => {
    const { swiss } = signers(pki);
    const plain = Buffer.from(await buildCadesSignature(content, swiss));
    const imprint = createHash("sha256")
      .update(
        (() => {
          // The signature value: the last OCTET STRING of the SignerInfo.
          const signedData = children(
            plain,
            children(plain, readTlv(plain))[1]!,
          )[0]!;
          const parts = children(plain, signedData);
          const signerInfo = children(plain, parts[parts.length - 1]!)[0]!;
          const value = children(plain, signerInfo).at(-1)!;

          return plain.subarray(value.contentStart, value.end);
        })(),
      )
      .digest();
    const tokens = [
      await requestDocumentTimestamp(imprint, `${pki.timestampUrl}?kind=plain`),
      await requestDocumentTimestamp(
        imprint,
        `${pki.timestampUrl}?kind=swiss-issued`,
      ),
    ];
    const cms = withSeparateTimestamps(plain, tokens);

    assert.equal(
      readOid(cms, children(cms, readTlv(cms))[0]!),
      CMS_OIDS.signedData,
    );

    const checked = checkSignerSignature(cms, digest, {
      level: "qualified_ch",
      swissTimestampServices: listed(pki),
    });

    assert.equal(checked.timestamped, true);
    assert.equal(checked.timestampedSwissQualified, true);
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
        { swissQualifiedBy: listed(pki) },
      );
    const check = (cms: Buffer) =>
      checkSignerSignature(cms, digest, {
        level: "qualified_ch",
        swissTimestampServices: listed(pki),
      });

    // The provider's ordinary time stamp checks out, so without
    // swissQualifiedBy it is kept.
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

    // With swissQualifiedBy it is replaced by a Swiss one, and only that
    // one is left.
    pki.state.timestampKind = "swiss-issued";

    const stamped = await swissStamp(providerStamped);

    assert.equal(check(stamped).timestampedSwissQualified, true);
    assert.equal(timestampCount(stamped), 1);

    // A Swiss one is kept as it is.
    const requests = pki.state.timestampRequests;

    assert.deepEqual(await swissStamp(stamped), stamped);
    assert.equal(pki.state.timestampRequests, requests);

    // A time stamp the signature check would not take, here one made after
    // the signer's certificate ran out, is replaced, not kept.
    const expired = pki.issueSigner({
      commonName: "Alice Example",
      expired: true,
      legislation: ["CH"],
      qualified: true,
    });

    pki.state.timestampKind = "plain";

    const late = await addSignatureTimestamp(
      Buffer.from(await buildCadesSignature(content, expired)),
      (imprint) => requestDocumentTimestamp(imprint, pki.timestampUrl),
    );
    let asked = 0;

    await addSignatureTimestamp(late, (imprint) => {
      asked += 1;

      return requestDocumentTimestamp(imprint, pki.timestampUrl);
    });
    assert.equal(asked, 1);

    // What a service that is not Swiss qualified sends is added, but does
    // not count: the caller refuses the signature then (see
    // addSwissQualifiedTimestamp in provider-signing.ts).
    pki.state.timestampKind = "swiss-tstinfo";
    assert.equal(
      check(await swissStamp(plain)).timestampedSwissQualified,
      false,
    );
  });
});
