import {
  createHash,
  createPrivateKey,
  generateKeyPairSync,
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
  contentBytes,
  der,
  elementBytes,
  encode,
  encodeSmallInteger,
  readTlv,
  TAG,
} from "./der.ts";
import { parseCertificate } from "./pdf-ltv.ts";
import type { SealIdentity } from "./pdf-seal.ts";

// A certificate authority for tests, served over HTTP on this machine: its
// own certificate (for authority information access), an OCSP responder, a
// revocation list and an RFC 3161 time-stamping service whose tokens are
// signed for real, so a PDF reader can check every signature it makes.
//
// Only for tests. Nothing here is careful about anything but shape.

const OID = {
  caIssuers: "1.3.6.1.5.5.7.48.2",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  ocsp: "1.3.6.1.5.5.7.48.1",
  ocspBasic: "1.3.6.1.5.5.7.48.1.1",
  sha256: "2.16.840.1.101.3.4.2.1",
  sha256WithRsa: "1.2.840.113549.1.1.11",
  signedData: "1.2.840.113549.1.7.2",
  signingCertificate: "1.2.840.113549.1.9.16.2.12",
  signingCertificateV2: "1.2.840.113549.1.9.16.2.47",
  tstInfo: "1.2.840.113549.1.9.16.1.4",
} as const;

type KeyPair = { privateKeyPem: string; publicKeyPem: string };

function makeKeys(): KeyPair {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { format: "pem", type: "pkcs8" },
    publicKeyEncoding: { format: "pem", type: "spki" },
  });

  return { privateKeyPem: privateKey, publicKeyPem: publicKey };
}

function uri(url: string): Buffer {
  return encode(0x86, Buffer.from(url, "latin1"));
}

function binary(value: Buffer): string {
  return value.toString("binary");
}

function generalizedTime(date: Date): Buffer {
  const text = date
    .toISOString()
    .replace(/[-:T]/g, "")
    .replace(/\.\d+Z$/, "Z");

  return encode(TAG.generalizedTime, Buffer.from(text, "latin1"));
}

function utcTime(date: Date): Buffer {
  const text = date
    .toISOString()
    .slice(2)
    .replace(/[-:T]/g, "")
    .replace(/\.\d+Z$/, "Z");

  return encode(TAG.utcTime, Buffer.from(text, "latin1"));
}

function signSha256(data: Buffer, keys: KeyPair): Buffer {
  return sign("sha256", data, createPrivateKey(keys.privateKeyPem));
}

function bitString(value: Buffer): Buffer {
  return encode(TAG.bitString, Buffer.from([0]), value);
}

/** DER SET OF: the elements sorted by their encoding. */
function sortedSet(items: Buffer[]): Buffer {
  return der.set(...[...items].sort(Buffer.compare));
}

/** A subject attribute, as UTF8String when it is not plain ASCII. */
function subjectAttribute(
  type: string,
  value: string,
): forge.pki.CertificateField {
  return /^[\x00-\x7f]*$/.test(value)
    ? { type, value }
    : {
        type,
        // forge writes a UTF8String's value as UTF-8 itself.
        value,
        // forge reads this as the value's tag, though its types say class.
        valueTagClass: forge.asn1.Type.UTF8 as unknown as forge.asn1.Class,
      };
}

function issueCertificate({
  ca = false,
  commonName,
  expired = false,
  extensions = [],
  givenName,
  issuer,
  keys,
  serial,
  surname,
}: {
  ca?: boolean;
  commonName: string;
  /** Valid only until yesterday. */
  expired?: boolean;
  extensions?: object[];
  givenName?: string;
  issuer: { certificate: forge.pki.Certificate | null; keys: KeyPair };
  keys: KeyPair;
  serial: string;
  surname?: string;
}): forge.pki.Certificate {
  const certificate = forge.pki.createCertificate();
  const day = 24 * 60 * 60 * 1000;
  const notBefore = new Date(Date.now() - (expired ? 30 : 1) * day);
  const notAfter = new Date(Date.now() + (expired ? -1 : 365) * day);
  const subject = [
    subjectAttribute("2.5.4.3", commonName),
    ...(surname ? [subjectAttribute("2.5.4.4", surname)] : []),
    ...(givenName ? [subjectAttribute("2.5.4.42", givenName)] : []),
    { name: "organizationName", value: "Harbour & Finch Test CA" },
  ];

  certificate.serialNumber = serial;
  certificate.publicKey = forge.pki.publicKeyFromPem(keys.publicKeyPem);
  certificate.validity.notBefore = notBefore;
  certificate.validity.notAfter = notAfter;
  certificate.setSubject(subject);
  certificate.setIssuer(
    issuer.certificate ? issuer.certificate.subject.attributes : subject,
  );
  certificate.setExtensions([
    { cA: ca, critical: true, name: "basicConstraints" },
    ca
      ? { critical: true, cRLSign: true, keyCertSign: true, name: "keyUsage" }
      : {
          critical: true,
          digitalSignature: true,
          name: "keyUsage",
          nonRepudiation: true,
        },
    { name: "subjectKeyIdentifier" },
    ...extensions,
  ]);
  certificate.sign(
    forge.pki.privateKeyFromPem(issuer.keys.privateKeyPem),
    forge.md.sha256.create(),
  );

  return certificate;
}

/** A certificate and its keys, to issue others with. */
export type TestIssuer = {
  certificate: forge.pki.Certificate;
  der: Buffer;
  keys: KeyPair;
};

/**
 * A certificate for chain tests: a CA unless `ca` is false, self-signed
 * without an issuer, with new keys unless `keys` gives the same ones as
 * another (a CA cross-signed by two issuers).
 */
export function issueTestCertificate({
  ca = true,
  commonName,
  expired = false,
  issuer,
  keys = makeKeys(),
  serial,
}: {
  ca?: boolean;
  commonName: string;
  expired?: boolean;
  issuer?: TestIssuer;
  keys?: KeyPair;
  serial: string;
}): TestIssuer {
  const certificate = issueCertificate({
    ca,
    commonName,
    expired,
    issuer: issuer ?? { certificate: null, keys },
    keys,
    serial,
  });

  return { certificate, der: certificateDer(certificate), keys };
}

function certificateDer(certificate: forge.pki.Certificate): Buffer {
  return Buffer.from(
    forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes(),
    "binary",
  );
}

/** A QcCClegislation statement naming these countries (EN 319 412-5). */
function qcLegislation(countries: string[]): Buffer {
  return der.sequence(
    der.oid("0.4.0.1862.1.7"),
    der.sequence(
      ...countries.map((country) =>
        encode(0x13, Buffer.from(country, "latin1")),
      ),
    ),
  );
}

export type TestPki = {
  close: () => Promise<void>;
  /** The CA certificate, DER. */
  caCertificate: Buffer;
  /**
   * A person's signing certificate from the CA, as a signing provider would
   * hold it; `qualified` adds the qualified certificate statements, and
   * `legislation` a QcCClegislation statement naming those countries (["CH"]
   * for a Swiss ZertES certificate).
   */
  issueSigner: (options: {
    commonName: string;
    /** Given name and surname, as national eID certificates carry them. */
    givenName?: string;
    legislation?: string[];
    /**
     * A second QcCClegislation statement, naming these, or "missing" for
     * one without its countries at all.
     */
    moreLegislation?: string[] | "missing";
    qualified?: boolean;
    /**
     * A short-term certificate that says its issuer publishes no
     * revocation status for it: RFC 9608 noRevAvail, or ETSI
     * valassured-ST-certs.
     */
    shortTerm?: "noRevAvail" | "valAssured";
    surname?: string;
    /** Valid only until yesterday. */
    expired?: boolean;
  }) => SealIdentity & { certificate: Buffer };
  /** A seal identity issued by the CA, its chain holding only itself. */
  seal: SealIdentity;
  sealCertificate: Buffer;
  /** Switches and counters for the services. */
  state: {
    caFetches: number;
    crlFetches: number;
    /** Extensions put in the revocation list, each an Extension, DER. */
    crlExtensions: Buffer[];
    ocspDown: boolean;
    ocspRequests: number;
    /**
     * Who signs OCSP answers: the CA, a responder the CA authorized for it,
     * or another certificate from the CA that is not allowed to.
     */
    ocspSigner: "ca" | "delegated" | "unauthorized";
    /** Serial numbers (hex, lowercase) the CA says are revoked. */
    revoked: Set<string>;
    /** How long ago the revocation answers say they were made. */
    staleByMs: number;
    /** False: OCSP answers come without a next update. */
    ocspNextUpdate: boolean;
    timestampRequests: number;
    /**
     * What the time-stamping service's tokens are. plain (the default): an
     * ordinary unit. swiss-certificate: a unit whose own certificate is on
     * the stand-in Swiss trusted list (swissTimestampServices), as
     * DigiCert's are; swiss-issued: a unit issued by a CA on it, as
     * Swisscom's and SwissSign's are. swiss-tstinfo and eu-tstinfo: an
     * unlisted unit that marks its TSTInfo as qualified, under Swiss law
     * or not. swiss-not-for-timestamps: a listed CA's certificate without
     * id-kp-timeStamping, such as a person's own. swiss-future: the listed
     * unit, dated an hour ahead. swiss-unnamed: the listed unit, without
     * the signing-certificate attributes that name it. A request to
     * timestampUrl?kind=... uses that kind instead, for one request.
     */
    timestampKind: TimestampKind;
    /** The Authorization header of the last timestamp request. */
    timestampAuthorization: string | null;
  };
  /**
   * The stand-in for the Swiss trusted list's qualified time-stamping
   * services: the swiss-certificate unit and the swiss-issued unit's CA.
   */
  swissTimestampServices: Buffer[];
  /** The same as PEM, for ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES. */
  swissTimestampServicesPem: string;
  timestampUrl: string;
};

export type TimestampKind =
  | "eu-tstinfo"
  | "plain"
  | "swiss-certificate"
  | "swiss-future"
  | "swiss-issued"
  | "swiss-not-for-timestamps"
  | "swiss-tstinfo"
  | "swiss-unnamed";

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks);
}

export async function startTestPki(): Promise<TestPki> {
  let handler: (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<void> = async (_request, response) => {
    response.writeHead(503).end();
  };
  const server = createServer((request, response) => {
    handler(request, response).catch(() => {
      response.writeHead(500).end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const address = server.address();
  const base = `http://127.0.0.1:${String(typeof address === "object" && address ? address.port : 0)}`;
  const caKeys = makeKeys();
  const ca = issueCertificate({
    ca: true,
    commonName: "Test Root CA",
    issuer: { certificate: null, keys: caKeys },
    keys: caKeys,
    serial: "01",
  });
  const caDer = certificateDer(ca);
  const caParsed = parseCertificate(caDer);
  const infoAccess = {
    id: "1.3.6.1.5.5.7.1.1",
    value: binary(
      der.sequence(
        der.sequence(der.oid(OID.ocsp), uri(`${base}/ocsp`)),
        der.sequence(der.oid(OID.caIssuers), uri(`${base}/ca.cer`)),
      ),
    ),
  };
  const crlPoints = {
    id: "2.5.29.31",
    value: binary(
      der.sequence(
        der.sequence(encode(0xa0, encode(0xa0, uri(`${base}/ca.crl`)))),
      ),
    ),
  };
  const sealKeys = makeKeys();
  const sealCertificate = issueCertificate({
    commonName: "Harbour & Finch document seal",
    extensions: [infoAccess, crlPoints],
    issuer: { certificate: ca, keys: caKeys },
    keys: sealKeys,
    serial: "1001",
  });
  const sealDer = certificateDer(sealCertificate);
  const tsaKeys = makeKeys();
  const tsaCertificate = issueCertificate({
    commonName: "Test Time-Stamping Authority",
    extensions: [
      { critical: true, name: "extKeyUsage", timeStamping: true },
      infoAccess,
      crlPoints,
    ],
    issuer: { certificate: ca, keys: caKeys },
    keys: tsaKeys,
    serial: "2001",
  });
  const tsaDer = certificateDer(tsaCertificate);
  const tsaParsed = parseCertificate(tsaDer);
  // A Swiss qualified time-stamping service's CA, as the Swiss trusted list
  // names Swisscom's and SwissSign's, and a unit it issued.
  const swissTsaCaKeys = makeKeys();
  const swissTsaCaCertificate = issueCertificate({
    ca: true,
    commonName: "Test ZertES TSA CA",
    issuer: { certificate: ca, keys: caKeys },
    keys: swissTsaCaKeys,
    serial: "2004",
  });
  const swissTsaCaDer = certificateDer(swissTsaCaCertificate);
  // A time-stamping unit with a Swiss qualified certificate: QcCompliance,
  // QcSSCD, QcType eseal and QcCClegislation "CH", as SwissSign issues them.
  const swissTsaKeys = makeKeys();
  const swissTsaDer = certificateDer(
    issueCertificate({
      commonName: "Test ZertES TSA Unit",
      extensions: [
        { critical: true, name: "extKeyUsage", timeStamping: true },
        infoAccess,
        crlPoints,
        {
          id: "1.3.6.1.5.5.7.1.3",
          value: binary(
            der.sequence(
              der.sequence(der.oid("0.4.0.1862.1.1")),
              der.sequence(der.oid("0.4.0.1862.1.4")),
              der.sequence(
                der.oid("0.4.0.1862.1.6"),
                der.sequence(der.oid("0.4.0.1862.1.6.2")),
              ),
              qcLegislation(["CH"]),
            ),
          ),
        },
      ],
      issuer: { certificate: ca, keys: caKeys },
      keys: swissTsaKeys,
      serial: "2002",
    }),
  );
  const swissTsaParsed = parseCertificate(swissTsaDer);
  const swissIssuedKeys = makeKeys();
  const swissIssuedDer = certificateDer(
    issueCertificate({
      commonName: "Test ZertES TSA Unit 2",
      extensions: [
        { critical: true, name: "extKeyUsage", timeStamping: true },
        infoAccess,
        crlPoints,
      ],
      issuer: { certificate: swissTsaCaCertificate, keys: swissTsaCaKeys },
      keys: swissIssuedKeys,
      serial: "2005",
    }),
  );
  const swissIssuedParsed = parseCertificate(swissIssuedDer);
  // A Swiss qualified certificate that is not for time-stamping, such as a
  // person's own: no extended key usage for it. From the listed CA, so
  // that only the key usage tells it apart.
  const swissSignerKeys = makeKeys();
  const swissSignerDer = certificateDer(
    issueCertificate({
      commonName: "Test Swiss qualified signer",
      extensions: [
        infoAccess,
        crlPoints,
        {
          id: "1.3.6.1.5.5.7.1.3",
          value: binary(
            der.sequence(
              der.sequence(der.oid("0.4.0.1862.1.1")),
              der.sequence(der.oid("0.4.0.1862.1.4")),
              der.sequence(
                der.oid("0.4.0.1862.1.6"),
                der.sequence(der.oid("0.4.0.1862.1.6.1")),
              ),
              qcLegislation(["CH"]),
            ),
          ),
        },
      ],
      issuer: { certificate: swissTsaCaCertificate, keys: swissTsaCaKeys },
      keys: swissSignerKeys,
      serial: "2003",
    }),
  );
  const swissSignerParsed = parseCertificate(swissSignerDer);
  const responderKeys = makeKeys();
  const responderDer = certificateDer(
    issueCertificate({
      commonName: "Test OCSP Responder",
      extensions: [
        // Extended key usage: OCSP signing, which forge has no name for.
        {
          id: "2.5.29.37",
          value: binary(der.sequence(der.oid("1.3.6.1.5.5.7.3.9"))),
        },
        // id-pkix-ocsp-nocheck: no revocation check for the responder.
        { id: "1.3.6.1.5.5.7.48.1.5", value: binary(der.null()) },
      ],
      issuer: { certificate: ca, keys: caKeys },
      keys: responderKeys,
      serial: "3001",
    }),
  );
  const strangerKeys = makeKeys();
  const strangerDer = certificateDer(
    issueCertificate({
      commonName: "Another subscriber",
      issuer: { certificate: ca, keys: caKeys },
      keys: strangerKeys,
      serial: "3002",
    }),
  );
  const state: TestPki["state"] = {
    caFetches: 0,
    crlExtensions: [],
    crlFetches: 0,
    ocspDown: false,
    ocspRequests: 0,
    ocspSigner: "ca",
    revoked: new Set(),
    staleByMs: 0,
    ocspNextUpdate: true,
    timestampAuthorization: null,
    timestampKind: "plain",
    timestampRequests: 0,
  };
  let tokenSerial = 1;

  function ocspAnswer(requestBody: Buffer): Buffer {
    // OCSPRequest > TBSRequest > requestList > Request > CertID
    let node = readTlv(requestBody);

    for (let depth = 0; depth < 4; depth += 1) {
      node = children(requestBody, node)[0]!;
    }

    const certId = elementBytes(requestBody, node);
    const serial = contentBytes(requestBody, children(requestBody, node)[3]!);
    const now = new Date(Date.now() - state.staleByMs);
    const revoked = state.revoked.has(
      serial.toString("hex").replace(/^0+/, ""),
    );
    const single = der.sequence(
      certId,
      revoked ? encode(0xa1, generalizedTime(now)) : encode(0x80),
      generalizedTime(now),
      ...(state.ocspNextUpdate
        ? [
            encode(
              0xa0,
              generalizedTime(new Date(now.getTime() + 60 * 60 * 1000)),
            ),
          ]
        : []),
    );
    const signer =
      state.ocspSigner === "delegated"
        ? { der: responderDer, keys: responderKeys }
        : state.ocspSigner === "unauthorized"
          ? { der: strangerDer, keys: strangerKeys }
          : null;
    const responseData = der.sequence(
      encode(
        0xa1,
        signer
          ? parseCertificate(signer.der).subjectName
          : caParsed.subjectName,
      ),
      generalizedTime(now),
      der.sequence(single),
    );
    const basic = der.sequence(
      responseData,
      algorithm(OID.sha256WithRsa),
      bitString(signSha256(responseData, signer?.keys ?? caKeys)),
      ...(signer ? [encode(0xa0, der.sequence(signer.der))] : []),
    );

    return der.sequence(
      encode(TAG.enumerated, Buffer.from([0])),
      encode(0xa0, der.sequence(der.oid(OID.ocspBasic), der.octets(basic))),
    );
  }

  function revocationList(): Buffer {
    const now = new Date(Date.now() - state.staleByMs);
    const entries = [...state.revoked].map((serial) =>
      der.sequence(
        encode(
          TAG.integer,
          Buffer.from(serial.length % 2 ? `0${serial}` : serial, "hex"),
        ),
        utcTime(now),
      ),
    );
    const tbs = der.sequence(
      encodeSmallInteger(1),
      algorithm(OID.sha256WithRsa),
      caParsed.subjectName,
      utcTime(now),
      utcTime(new Date(now.getTime() + 24 * 60 * 60 * 1000)),
      ...(entries.length > 0 ? [der.sequence(...entries)] : []),
      ...(state.crlExtensions.length > 0
        ? [encode(0xa0, der.sequence(...state.crlExtensions))]
        : []),
    );

    return der.sequence(
      tbs,
      algorithm(OID.sha256WithRsa),
      bitString(signSha256(tbs, caKeys)),
    );
  }

  function timestampAnswer(requestBody: Buffer, kind: TimestampKind): Buffer {
    // TimeStampReq { version, messageImprint, nonce, certReq }
    const fields = children(requestBody, readTlv(requestBody));
    const messageImprint = elementBytes(requestBody, fields[1]!);
    const nonce = fields.slice(2).find((field) => field.tag === TAG.integer);
    // TSTInfo extensions [1]: qcStatements saying the time stamp is
    // qualified (esi4-qtstStatement-1), under Swiss law for Swisscom's.
    const qualifiedExtensions =
      kind === "swiss-tstinfo" || kind === "eu-tstinfo"
        ? [
            encode(
              0xa1,
              der.sequence(
                der.oid("1.3.6.1.5.5.7.1.3"),
                der.octets(
                  der.sequence(
                    der.sequence(der.oid("0.4.0.19422.1.1")),
                    ...(kind === "swiss-tstinfo"
                      ? [qcLegislation(["CH"])]
                      : []),
                  ),
                ),
              ),
            ),
          ]
        : [];
    const tstInfo = der.sequence(
      encodeSmallInteger(1),
      der.oid("1.2.3.4.1"),
      messageImprint,
      encodeSmallInteger(tokenSerial++),
      generalizedTime(
        new Date(Date.now() + (kind === "swiss-future" ? 60 * 60 * 1000 : 0)),
      ),
      ...(nonce ? [elementBytes(requestBody, nonce)] : []),
      ...qualifiedExtensions,
    );
    const unit =
      kind === "swiss-certificate" ||
      kind === "swiss-future" ||
      kind === "swiss-unnamed"
        ? { der: swissTsaDer, keys: swissTsaKeys, parsed: swissTsaParsed }
        : kind === "swiss-issued"
          ? {
              der: swissIssuedDer,
              keys: swissIssuedKeys,
              parsed: swissIssuedParsed,
            }
          : kind === "swiss-not-for-timestamps"
            ? {
                der: swissSignerDer,
                keys: swissSignerKeys,
                parsed: swissSignerParsed,
              }
            : { der: tsaDer, keys: tsaKeys, parsed: tsaParsed };
    const attributes = [
      der.sequence(der.oid(OID.contentType), der.set(der.oid(OID.tstInfo))),
      der.sequence(
        der.oid(OID.messageDigest),
        der.set(der.octets(createHash("sha256").update(tstInfo).digest())),
      ),
      // macOS ships LibreSSL's openssl ts -verify, which checks ESSCertID
      // (v1), while OpenSSL checks ESSCertIDv2.
      ...(kind === "swiss-unnamed"
        ? []
        : [
            der.sequence(
              der.oid(OID.signingCertificate),
              der.set(
                der.sequence(
                  der.sequence(
                    der.sequence(
                      der.octets(createHash("sha1").update(unit.der).digest()),
                    ),
                  ),
                ),
              ),
            ),
            der.sequence(
              der.oid(OID.signingCertificateV2),
              der.set(
                der.sequence(
                  der.sequence(
                    der.sequence(
                      der.octets(
                        createHash("sha256").update(unit.der).digest(),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ]),
    ].sort(Buffer.compare);
    const signerInfo = der.sequence(
      encodeSmallInteger(1),
      der.sequence(
        unit.parsed.issuerName,
        encode(TAG.integer, unit.parsed.serial),
      ),
      algorithm(OID.sha256),
      encode(0xa0, ...attributes),
      algorithm(OID.sha256WithRsa),
      der.octets(signSha256(sortedSet(attributes), unit.keys)),
    );
    const signedData = der.sequence(
      encodeSmallInteger(3),
      der.set(algorithm(OID.sha256)),
      der.sequence(der.oid(OID.tstInfo), encode(0xa0, der.octets(tstInfo))),
      encode(
        0xa0,
        unit.der,
        ...(kind === "swiss-issued" || kind === "swiss-not-for-timestamps"
          ? [swissTsaCaDer]
          : []),
        caDer,
      ),
      der.set(signerInfo),
    );
    const token = der.sequence(
      der.oid(OID.signedData),
      encode(0xa0, signedData),
    );

    return der.sequence(der.sequence(encodeSmallInteger(0)), token);
  }

  handler = async (request, response) => {
    const body = await readBody(request);

    if (request.url === "/ca.cer") {
      state.caFetches += 1;
      response
        .writeHead(200, { "content-type": "application/pkix-cert" })
        .end(caDer);
    } else if (request.url === "/ca.crl") {
      state.crlFetches += 1;
      response
        .writeHead(200, { "content-type": "application/pkix-crl" })
        .end(revocationList());
    } else if (request.url === "/ocsp") {
      state.ocspRequests += 1;

      if (state.ocspDown) {
        response.writeHead(503).end();
      } else {
        response
          .writeHead(200, { "content-type": "application/ocsp-response" })
          .end(ocspAnswer(body));
      }
    } else if (request.url?.split("?")[0] === "/tsa") {
      const kind = new URL(request.url, "http://pki").searchParams.get("kind");

      state.timestampRequests += 1;
      state.timestampAuthorization = request.headers.authorization ?? null;
      response
        .writeHead(200, { "content-type": "application/timestamp-reply" })
        .end(
          timestampAnswer(
            body,
            (kind as TimestampKind | null) ?? state.timestampKind,
          ),
        );
    } else {
      response.writeHead(404).end();
    }
  };

  let signerSerial = 0x4000;
  const issueSigner: TestPki["issueSigner"] = ({
    commonName,
    expired,
    givenName,
    legislation,
    moreLegislation,
    qualified,
    shortTerm,
    surname,
  }) => {
    const keys = makeKeys();
    // QCStatements: QcCompliance, QcSSCD, QcType esign (ETSI EN 319 412-5).
    const qcStatements = {
      id: "1.3.6.1.5.5.7.1.3",
      value: binary(
        der.sequence(
          der.sequence(der.oid("0.4.0.1862.1.1")),
          der.sequence(der.oid("0.4.0.1862.1.4")),
          der.sequence(
            der.oid("0.4.0.1862.1.6"),
            der.sequence(der.oid("0.4.0.1862.1.6.1")),
          ),
          ...(legislation ? [qcLegislation(legislation)] : []),
          ...(moreLegislation === "missing"
            ? [der.sequence(der.oid("0.4.0.1862.1.7"))]
            : moreLegislation
              ? [qcLegislation(moreLegislation)]
              : []),
        ),
      ),
    };

    signerSerial += 1;

    const certificate = issueCertificate({
      commonName,
      expired,
      extensions: [
        infoAccess,
        crlPoints,
        ...(qualified ? [qcStatements] : []),
        ...(shortTerm
          ? [
              {
                id:
                  shortTerm === "noRevAvail" ? "2.5.29.56" : "0.4.0.194121.2.1",
                value: binary(der.null()),
              },
            ]
          : []),
      ],
      givenName,
      issuer: { certificate: ca, keys: caKeys },
      keys,
      serial: signerSerial.toString(16),
      surname,
    });

    return {
      certificate: certificateDer(certificate),
      certificateChainPem: [
        forge.pki.certificateToPem(certificate),
        forge.pki.certificateToPem(ca),
      ],
      privateKeyPem: keys.privateKeyPem,
    };
  };

  return {
    caCertificate: caDer,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    issueSigner,
    seal: {
      certificateChainPem: [forge.pki.certificateToPem(sealCertificate)],
      privateKeyPem: sealKeys.privateKeyPem,
    },
    sealCertificate: sealDer,
    state,
    swissTimestampServices: [swissTsaDer, swissTsaCaDer],
    swissTimestampServicesPem: [swissTsaDer, swissTsaCaDer]
      .map(
        (certificate) =>
          `-----BEGIN CERTIFICATE-----\n${certificate.toString("base64")}\n-----END CERTIFICATE-----\n`,
      )
      .join(""),
    timestampUrl: `${base}/tsa`,
  };
}
