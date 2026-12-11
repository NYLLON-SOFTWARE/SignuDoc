import assert from "node:assert/strict";
import test from "node:test";

import { parseCertificate } from "./pdf-ltv.ts";
import { issueTestCertificate, startTestPki } from "./pki-test-support.ts";
import {
  SWISSCOM_ROOT_CA_4,
  SWISSCOM_TSS_CA_4,
  SWISSSIGN_TSA_ICA_2023,
} from "./swiss-pki-fixtures.ts";
import {
  isFromSwissTimestampService,
  readSwissTrustedList,
  swissTimestampServices,
} from "./swiss-trusted-list.ts";

const TSA = "https://uri.tsl-switzerland.ch/TrstSvc/Svctype/TSA/QTST";
const CA = "https://uri.tsl-switzerland.ch/TrstSvc/Svctype/CA/QC";
const GRANTED =
  "https://uri.tsl-switzerland.ch/TrstSvc/TrustedList/Svcstatus/granted";
const WITHDRAWN =
  "https://uri.tsl-switzerland.ch/TrstSvc/TrustedList/Svcstatus/withdrawn";

function service(type: string, status: string, name: string, history = "") {
  return `<TSPService><ServiceInformation>
    <ServiceTypeIdentifier>${type}</ServiceTypeIdentifier>
    <ServiceName><Name xml:lang="en">${name}</Name></ServiceName>
    <ServiceDigitalIdentity><DigitalId><X509Certificate>
      ${SWISSCOM_TSS_CA_4}
    </X509Certificate></DigitalId></ServiceDigitalIdentity>
    <ServiceStatus>${status}</ServiceStatus>
  </ServiceInformation>${history}</TSPService>`;
}

test("the trusted list's granted qualified time-stamping services are read, and nothing else", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<TrustServiceStatusList xmlns="http://uri.etsi.org/02231/v2#">
  <SchemeInformation>
    <TSLSequenceNumber>13</TSLSequenceNumber>
    <NextUpdate><dateTime>2027-06-09T10:15:00Z</dateTime></NextUpdate>
  </SchemeInformation>
  <TrustServiceProviderList><TrustServiceProvider>
    <TSPInformation><TSPName><Name xml:lang="en">Swisscom &amp; Co</Name></TSPName></TSPInformation>
    <TSPServices>
      ${service(TSA, GRANTED, "Time stamps")}
      ${service(CA, GRANTED, "Certificates")}
      ${service(
        TSA,
        WITHDRAWN,
        "Old time stamps",
        // Granted once: the history does not count, only the current status.
        `<ServiceHistory><ServiceHistoryInstance><ServiceStatus>${GRANTED}</ServiceStatus></ServiceHistoryInstance></ServiceHistory>`,
      )}
    </TSPServices>
  </TrustServiceProvider></TrustServiceProviderList>
</TrustServiceStatusList>`;
  const list = readSwissTrustedList(xml);

  assert.equal(list.sequenceNumber, 13);
  assert.equal(list.nextUpdate, "2027-06-09T10:15:00Z");
  assert.deepEqual(
    list.timestampServices.map(({ name, provider }) => ({ name, provider })),
    [{ name: "Time stamps", provider: "Swisscom & Co" }],
  );
  assert.throws(() => readSwissTrustedList("<html></html>"), /trusted list/);
});

test("the kept copy of the list names Swisscom's and SwissSign's time-stamping services", () => {
  const services = swissTimestampServices({});
  const fingerprints = services.map((certificate) => certificate.fingerprint);

  for (const listed of [SWISSCOM_TSS_CA_4, SWISSSIGN_TSA_ICA_2023]) {
    assert.ok(
      fingerprints.includes(
        parseCertificate(Buffer.from(listed, "base64")).fingerprint,
      ),
    );
  }

  // A service on the list counts as itself; the root that issued it is
  // not a time-stamping service.
  assert.equal(
    isFromSwissTimestampService(
      parseCertificate(Buffer.from(SWISSCOM_TSS_CA_4, "base64")),
      [],
      services,
    ),
    true,
  );
  assert.equal(
    isFromSwissTimestampService(
      parseCertificate(Buffer.from(SWISSCOM_ROOT_CA_4, "base64")),
      [],
      services,
    ),
    false,
  );
});

test("a time-stamping unit counts when it chains to a listed service through certificates it carries", async () => {
  const pki = await startTestPki();

  try {
    const services = pki.swissTimestampServices.map((certificate) =>
      parseCertificate(certificate),
    );
    const [listedUnit, listedCa] = services;
    const ordinary = parseCertificate(pki.sealCertificate);
    const root = parseCertificate(pki.caCertificate);

    assert.equal(isFromSwissTimestampService(listedUnit!, [], services), true);
    // The seal certificate comes from the root, which is not listed, and
    // a listed unit's own certificate issues nothing.
    assert.equal(
      isFromSwissTimestampService(ordinary, [root], services),
      false,
    );
    assert.equal(
      isFromSwissTimestampService(listedCa!, [], [listedUnit!]),
      false,
    );

    // Certificates added by the install count as listed.
    const extra = swissTimestampServices({
      ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES:
        pki.swissTimestampServicesPem.replace(/\n/g, "\\n"),
    });

    assert.equal(
      extra.length,
      swissTimestampServices({}).length + services.length,
    );
    assert.equal(isFromSwissTimestampService(listedUnit!, [], extra), true);

    // Certificates there that cannot be read are left out, and the rest
    // still count: this runs for every signature, after it was paid for.
    const warn = console.warn;

    console.warn = () => {};

    try {
      for (const broken of [
        "MIIB",
        "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----",
      ]) {
        assert.equal(
          swissTimestampServices({
            ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES: broken,
          }).length,
          swissTimestampServices({}).length,
        );
      }

      assert.equal(
        swissTimestampServices({
          ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES: `-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n${pki.swissTimestampServicesPem}`,
        }).length,
        swissTimestampServices({}).length + services.length,
      );
    } finally {
      console.warn = warn;
    }
  } finally {
    await pki.close();
  }
});

test("every certificate on the way to a listed service has to be valid at the time stamp's time, and each path is tried", () => {
  const read = (issued: { der: Buffer }) => parseCertificate(issued.der);
  const listedRoot = issueTestCertificate({
    commonName: "Listed Root",
    serial: "01",
  });
  const otherRoot = issueTestCertificate({
    commonName: "Other Root",
    serial: "02",
  });
  // One intermediate CA, issued by both roots (cross-signed), and once
  // more by the listed root, expired. The unit is the intermediate's.
  const intermediateKeys = issueTestCertificate({
    commonName: "Keys",
    serial: "03",
  }).keys;
  const intermediate = (issuer: typeof listedRoot, expired = false) =>
    issueTestCertificate({
      commonName: "Intermediate",
      expired,
      issuer,
      keys: intermediateKeys,
      serial: expired ? "05" : "04",
    });
  const viaListed = intermediate(listedRoot);
  const viaOther = intermediate(otherRoot);
  const viaListedExpired = intermediate(listedRoot, true);
  const unit = read(
    issueTestCertificate({
      ca: false,
      commonName: "Unit",
      issuer: viaListed,
      serial: "06",
    }),
  );
  const services = [read(listedRoot)];

  assert.equal(
    isFromSwissTimestampService(unit, [read(viaListed)], services),
    true,
  );
  // The cross-signed copy carried first, with its own root, does not hide
  // the path through the listed root.
  assert.equal(
    isFromSwissTimestampService(
      unit,
      [read(viaOther), read(otherRoot), read(viaListed)],
      services,
    ),
    true,
  );
  assert.equal(
    isFromSwissTimestampService(
      unit,
      [read(viaOther), read(otherRoot)],
      services,
    ),
    false,
  );
  // An expired intermediate is no way through.
  assert.equal(
    isFromSwissTimestampService(unit, [read(viaListedExpired)], services),
    false,
  );
  // Nor is a listed CA that had expired at the time stamp's time, or not
  // yet begun.
  const expiredRoot = issueTestCertificate({
    commonName: "Listed Root",
    expired: true,
    keys: listedRoot.keys,
    serial: "07",
  });

  assert.equal(
    isFromSwissTimestampService(unit, [read(viaListed)], [read(expiredRoot)]),
    false,
  );
  assert.equal(
    isFromSwissTimestampService(
      unit,
      [read(viaListed)],
      services,
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
    ),
    false,
  );
});

test("a service commented out of the trusted list is not on it", () => {
  const xml = `<TrustServiceStatusList>
  <TSLSequenceNumber>14</TSLSequenceNumber>
  <NextUpdate><dateTime>2027-12-01T00:00:00Z</dateTime></NextUpdate>
  <TrustServiceProvider><TSPName><Name>Swisscom</Name></TSPName>
    <!-- ${service(TSA, GRANTED, "Retired")} -->
  </TrustServiceProvider>
</TrustServiceStatusList>`;

  assert.deepEqual(readSwissTrustedList(xml).timestampServices, []);
});
