<!--
Fork-only draft of the description for upstream pull request 1, from the
branch seal-without-copying. Not for any pull request's files.
-->

# Title

Seal PDFs without copying them

# Body

Sealing a large PDF held several full copies of it in memory at once. This
removes those copies. What is written into a sealed PDF is unchanged.

## Memory

A 19 MB, 200-page PDF with four signers, rendered, stamped and sealed:

| Seal                                 | Extra peak memory before | After       |
| ------------------------------------ | ------------------------ | ----------- |
| Default (self-signed, no timestamp)  | ~168 MB                  | **~87 MB**  |
| B-LTA (CA seal, timestamp, OCSP/CRL) | ~324 MB                  | **~125 MB** |

It also uses less CPU. That means a smaller function memory setting (and
bill) on Vercel, and more room for large envelopes sealed at once on a small
self-hosted server. I found it while running SignuDoc where a request gets
128 MB in all.

How it was measured: peak RSS under Node 24 with very frequent GC
(`node --gc-interval=2000`), above the process's baseline, once the fonts
are loaded, with and without the render step. RSS includes memory the
allocator hasn't handed back yet, so these are upper bounds.

## What changed

- **The seal is signed in place** (`pdf-seal.ts`), instead of with
  `@signpdf/signpdf`'s `SignPdf`. The document is saved once with the
  placeholder, the byte range is written into the saved bytes, the two
  ranges around the slot are hashed in turn, and the CMS is written into the
  slot. Before, the input copy, three `Buffer.concat`s and our own signer's
  copies came to seven copies of the file.
- **The source bytes are let go once pdf-lib has parsed them**
  (`loadSourcePdf` in `pdf-finalize.ts`). pdf-lib copies every stream it
  reads, so they were only being held until the seal returned.
- **The incremental-update helpers don't copy the file** (`pdf-incremental.ts`).
  They search a `Buffer` view of it and decode only the short pieces they
  parse. `prepareSignedUpdate` returns `signedRanges` (views) instead of a
  concatenated `signedContent`, and `appendSignedUpdate` fills its own
  update in place. `fillSignature` still returns a copy, because provider
  signing keeps the bytes it passes in.
- **`clonePdf` is gone** (`seal-identity.ts`). If the time-stamping service
  fails, the same saved bytes are signed without a timestamp, instead of
  saving and parsing the document again.
- **Email attachments go to Resend as they are** (`email.ts`), without a
  copy first.
- **`@signpdf/signpdf` is removed** from `package.json`: nothing imports it
  now. `@signpdf/placeholder-pdf-lib` and `@signpdf/utils` are still used.

## What's left

Not in this pull request, in case they're useful later:

- For LTV, `loadLatest` still parses the whole file with pdf-lib to read the
  catalog, the DSS and the highest object number (twice for B-LTA). Reading
  just those would save the parse and its CPU, but it is a bigger change to
  code that has to be right.
- A completion email still holds the base64 and JSON encoding of its
  attachments, as Resend's API needs.

## Testing

- `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- `npm test`: 638 of 638 pass, including new tests for the update helpers
  (`pdf-incremental.test.ts`). The seal tests check signatures with
  Poppler's `pdfsig`.
- `npm run test:db`: 433 of 433 pass. Provider signing goes through
  `fillSignature` and `appendRevision`.
- `npm run build`, then `scripts/check-function-traces.ts`, pass.
- `npm run test:e2e`: 24 of 24 pass, including sealing, `/api/verify`,
  Part 11 mode and qualified signatures through the provider stand-in.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
