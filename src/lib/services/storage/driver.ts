import { isCloudflareWorkers } from "../../platform/runtime.ts";
import { type EnvSource } from "../../utils/env.ts";

// Which storage the app uses. Kept free of the drivers themselves so the
// request proxy can ask without loading them.

export type StorageDriver = "blob" | "local" | "r2";

const STORAGE_DRIVERS: readonly StorageDriver[] = ["blob", "local", "r2"];

/** True when a Vercel Blob store is connected to the project. */
export function hasBlobCredentials(env: EnvSource = process.env): boolean {
  return Boolean(
    env.BLOB_READ_WRITE_TOKEN?.trim() || env.BLOB_STORE_ID?.trim(),
  );
}

/**
 * - "blob": Vercel Blob. Chosen automatically once a Blob store is connected
 *   to the project, and always on Vercel, where there is no disk to keep
 *   files on.
 * - "r2": a Cloudflare R2 bucket bound to the Worker. The default on
 *   Cloudflare Workers, which have no disk to keep files on.
 * - "local": files on this machine's disk. The default everywhere else.
 *
 * STORAGE_DRIVER overrides the choice. `onWorkers` is detected from the
 * runtime unless given, so a caller can ask about another deployment.
 */
export function resolveStorageDriver(
  env: EnvSource = process.env,
  onWorkers: boolean = isCloudflareWorkers(),
): StorageDriver {
  const configuredDriver = env.STORAGE_DRIVER?.trim().toLowerCase();

  if (STORAGE_DRIVERS.includes(configuredDriver as StorageDriver)) {
    return configuredDriver as StorageDriver;
  }

  if (configuredDriver) {
    throw new Error(
      `Unknown STORAGE_DRIVER "${configuredDriver}". Use "blob", "local" or "r2", or leave it unset.`,
    );
  }

  if (hasBlobCredentials(env) || env.VERCEL === "1") {
    return "blob";
  }

  return onWorkers ? "r2" : "local";
}

/**
 * True when the browser can send a PDF straight to storage instead of
 * through the app. Vercel caps a request to the app at 4.5 MB, far below the
 * upload limit, so on Vercel Blob this is the only way a larger PDF gets in.
 */
export function supportsDirectUploads(env: EnvSource = process.env): boolean {
  return resolveStorageDriver(env) === "blob";
}
