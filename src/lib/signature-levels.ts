// The signature types a sender can choose, and why signing through a
// provider can come back unsigned. The schemas, the API description, the
// server and the signing page all read them from here, so a new one is
// added once.

/**
 * simple: SignuDoc's own; advanced: a certificate in the signer's name
 * (AdES); qualified: EU qualified (eIDAS QES); qualified_ch: Swiss
 * qualified (ZertES QES, with a Swiss qualified time stamp).
 */
export const ENVELOPE_SIGNATURE_LEVELS = [
  "simple",
  "advanced",
  "qualified",
  "qualified_ch",
] as const;

export type EnvelopeSignatureLevel = (typeof ENVELOPE_SIGNATURE_LEVELS)[number];

/** The levels a signer signs at a signing provider for. */
export const PROVIDER_SIGNATURE_LEVELS = [
  "advanced",
  "qualified",
  "qualified_ch",
] as const;

export type SignatureLevel = (typeof PROVIDER_SIGNATURE_LEVELS)[number];

/**
 * Why a signer came back from their signing provider without signing.
 * jurisdiction: the certificate is qualified under the other law (EU
 * against Swiss); level: it is not qualified at all; name: it is in
 * another name; timestamp: the install's Swiss qualified time-stamping
 * service is not set up right. In those four, signing again does not help
 * until something changes, and each try may cost the signer.
 */
export const PROVIDER_SIGNING_PROBLEMS = [
  "cancelled",
  "expired",
  "failed",
  "jurisdiction",
  "level",
  "name",
  "timestamp",
] as const;

export type ProviderSigningProblem = (typeof PROVIDER_SIGNING_PROBLEMS)[number];
