/**
 * What a sender can still download before a finished envelope is deleted.
 * Only a completed envelope has a signed PDF; a declined or voided one has
 * just its certificate (issue #235).
 */
export function describeFilesToKeep(envelopeStatus: string): string {
  return envelopeStatus === "completed"
    ? "il PDF firmato e il certificato"
    : "il certificato";
}

/**
 * "conservarli" for the two files of a completed envelope, "conservarlo" for
 * one: the whole verb, so a sentence reads "se vuoi conservarli".
 */
export function keepPronoun(
  envelopeStatus: string,
): "conservarli" | "conservarlo" {
  return envelopeStatus === "completed" ? "conservarli" : "conservarlo";
}
