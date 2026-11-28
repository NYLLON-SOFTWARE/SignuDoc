// The Vercel Blob SDK, loaded the first time it is used.
//
// Both of the SDK's entry points import undici, and undici compiles its HTTP
// parser from WebAssembly bytes as soon as it loads. Cloudflare Workers do not
// allow that, and undici leaves the failure unhandled, so on Workers merely
// importing the SDK logged an "unhandledRejection: CompileError" each time an
// isolate loaded a chunk that held it, although nothing there uses Blob
// (files are in R2). Loading it on first use keeps it out of a Worker
// altogether. Elsewhere it costs one import the first time a Blob store is
// used, and none after that.
//
// Import types from "@vercel/blob" with `import type` only: a value import
// brings undici back in.

export type VercelBlobSdk = typeof import("@vercel/blob");
export type VercelBlobClientSdk = typeof import("@vercel/blob/client");

let sdk: Promise<VercelBlobSdk> | undefined;
let clientSdk: Promise<VercelBlobClientSdk> | undefined;

export function loadVercelBlob(): Promise<VercelBlobSdk> {
  sdk ??= import("@vercel/blob").catch((error: unknown) => {
    sdk = undefined;
    throw error;
  });

  return sdk;
}

export function loadVercelBlobClient(): Promise<VercelBlobClientSdk> {
  clientSdk ??= import("@vercel/blob/client").catch((error: unknown) => {
    clientSdk = undefined;
    throw error;
  });

  return clientSdk;
}
