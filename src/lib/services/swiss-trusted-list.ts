// The Swiss qualified time-stamping services (ZertES), from the Swiss
// trusted list.
//
// Whether a time stamp is qualified under Swiss law is not something the
// time stamp can say for itself: any time-stamping service can put the
// markers of a qualified one (esi4-qtstStatement-1, QcCClegislation "CH")
// in its tokens, and some recognised ones, such as DigiCert's Swiss
// services, put none. What decides it is the list of recognised providers
// the Swiss accreditation service publishes (tsl-ch.xml): a service of type
// TSA/QTST whose current status is "granted". A time stamp is Swiss
// qualified when its unit's certificate is one the list names, or was
// issued, directly or through certificates the token carries, by one.
//
// The list is read from a copy kept in swiss-trusted-list-data.ts, so a
// check needs no network and gives the same answer each time. Run
// `node scripts/update-swiss-trusted-list.ts` to refresh it from the list
// (its NextUpdate says by when it is republished). An install can add
// certificates of its own with ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES, for
// a service recognised since its copy was made.

import { SWISS_TRUSTED_LIST } from "./swiss-trusted-list-data.ts";
import {
  isIssuedBy,
  isSelfSigned,
  parseCertificate,
  type Certificate,
} from "./pdf-ltv.ts";
import { readEnv, type EnvSource } from "../utils/env.ts";

export const SWISS_TRUSTED_LIST_URL =
  "https://trustedlist.tsl-switzerland.ch/tsl-ch.xml";

const QUALIFIED_TIMESTAMP_SERVICE =
  "https://uri.tsl-switzerland.ch/TrstSvc/Svctype/TSA/QTST";
const GRANTED =
  "https://uri.tsl-switzerland.ch/TrstSvc/TrustedList/Svcstatus/granted";

/** How many issuers up from a time-stamping unit a chain is followed. */
const MAX_CHAIN_LENGTH = 5;

export type TrustedTimestampService = {
  /** The service's certificate, base64 DER. */
  certificate: string;
  name: string;
  provider: string;
};

export type SwissTrustedList = {
  nextUpdate: string;
  sequenceNumber: number;
  timestampServices: TrustedTimestampService[];
};

function firstText(xml: string, tag: string): string | null {
  const match = new RegExp(
    `<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`,
  ).exec(xml);

  return match ? match[1]!.trim() : null;
}

function allBlocks(xml: string, tag: string): string[] {
  return [
    ...xml.matchAll(
      new RegExp(
        `<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`,
        "g",
      ),
    ),
  ].map((match) => match[1]!);
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * The qualified time-stamping services a Swiss trusted list (ETSI TS 119
 * 612) names as granted now. Only each service's current information
 * counts: its history lists what it was before, withdrawn included.
 */
export function readSwissTrustedList(source: string): SwissTrustedList {
  // A service commented out is not on the list.
  const xml = source.replace(/<!--[\s\S]*?-->/g, "");
  const sequenceNumber = Number(firstText(xml, "TSLSequenceNumber"));
  const nextUpdate = firstText(firstText(xml, "NextUpdate") ?? "", "dateTime");

  if (!Number.isInteger(sequenceNumber) || !nextUpdate) {
    throw new Error("This is not a trusted list (TSLSequenceNumber).");
  }

  const timestampServices: TrustedTimestampService[] = [];

  for (const provider of allBlocks(xml, "TrustServiceProvider")) {
    const providerName = decodeEntities(
      firstText(firstText(provider, "TSPName") ?? "", "Name") ?? "",
    );

    for (const service of allBlocks(provider, "TSPService")) {
      const information = firstText(service, "ServiceInformation") ?? "";

      if (
        firstText(information, "ServiceTypeIdentifier") !==
          QUALIFIED_TIMESTAMP_SERVICE ||
        firstText(information, "ServiceStatus") !== GRANTED
      ) {
        continue;
      }

      const name = decodeEntities(
        firstText(firstText(information, "ServiceName") ?? "", "Name") ?? "",
      );
      const identity = firstText(information, "ServiceDigitalIdentity") ?? "";

      for (const certificate of allBlocks(identity, "X509Certificate")) {
        const base64 = certificate.replace(/\s+/g, "");

        // Throws on something that is not a certificate.
        parseCertificate(Buffer.from(base64, "base64"));
        timestampServices.push({
          certificate: base64,
          name,
          provider: providerName,
        });
      }
    }
  }

  return { nextUpdate, sequenceNumber, timestampServices };
}

let bundled: Certificate[] | undefined;
let added: { certificates: Certificate[]; source: string } | undefined;

/**
 * The certificates of the Swiss qualified time-stamping services: the
 * trusted list's, and any the install adds in
 * ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES (PEM).
 *
 * A certificate there that cannot be read is left out, with a warning, and
 * does not stop anything else: this runs for every signature, after the
 * signer has paid the provider for it.
 */
export function swissTimestampServices(
  env: EnvSource = process.env,
): Certificate[] {
  bundled ??= SWISS_TRUSTED_LIST.timestampServices.map((service) =>
    parseCertificate(Buffer.from(service.certificate, "base64")),
  );

  const extra = readEnv(env, "ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES");

  if (!extra) {
    return bundled;
  }

  if (added?.source !== extra) {
    added = { certificates: readAddedCertificates(extra), source: extra };
  }

  return [...bundled, ...added.certificates];
}

function readAddedCertificates(pem: string): Certificate[] {
  const blocks = [
    ...pem
      .replace(/\\n/g, "\n")
      .matchAll(
        /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g,
      ),
  ];

  if (blocks.length === 0) {
    console.warn(
      "[signing] ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES has no PEM certificate (-----BEGIN CERTIFICATE-----), so it is not used.",
    );
  }

  return blocks.flatMap((block, index) => {
    try {
      return [
        parseCertificate(Buffer.from(block[1]!.replace(/\s+/g, ""), "base64")),
      ];
    } catch (error) {
      console.warn(
        `[signing] Certificate ${String(index + 1)} in ZERTES_TRUSTED_TIMESTAMP_CERTIFICATES cannot be read, so it is not used:`,
        error instanceof Error ? error.message : error,
      );

      return [];
    }
  });
}

/**
 * Whether a time-stamping unit's certificate is one of the services', or
 * was issued by one, directly or through the other certificates given
 * (those the time stamp carries). Only a service certificate that may
 * issue certificates (a CA) counts as an issuer; a unit's own certificate
 * counts only as itself. Every certificate on the way, the service's
 * included, has to have been valid at `at`, the time stamp's time. Each
 * possible issuer is tried, so a cross-signed CA carried first does not
 * hide a path that does reach the list.
 */
export function isFromSwissTimestampService(
  unit: Certificate,
  carried: readonly Certificate[],
  services: readonly Certificate[],
  at: Date = new Date(),
): boolean {
  const validAt = (certificate: Certificate) =>
    at >= new Date(certificate.x509.validFrom) &&
    at <= new Date(certificate.x509.validTo);
  // The certificates on the path being tried, so that one issued by
  // itself through others does not loop.
  const path = new Set<Certificate>();
  const reaches = (current: Certificate): boolean => {
    if (
      path.size >= MAX_CHAIN_LENGTH ||
      path.has(current) ||
      !validAt(current)
    ) {
      return false;
    }

    if (
      services.some(
        (service) =>
          validAt(service) &&
          (service.der.equals(current.der) ||
            (service.x509.ca && isIssuedBy(current, service))),
      )
    ) {
      return true;
    }

    if (isSelfSigned(current)) {
      return false;
    }

    path.add(current);

    const found = carried.some(
      (certificate) =>
        certificate.x509.ca &&
        isIssuedBy(current, certificate) &&
        reaches(certificate),
    );

    path.delete(current);

    return found;
  };

  return reaches(unit);
}
