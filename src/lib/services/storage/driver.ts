import { readEnv, type EnvSource } from "../../utils/env.ts";

// Which storage the app uses. Kept free of the drivers themselves so the
// request proxy can ask without loading them.

export type StorageDriver = "azure" | "blob" | "local";

/** True when a Vercel Blob store is connected to the project. */
export function hasBlobCredentials(env: EnvSource = process.env): boolean {
  return Boolean(
    env.BLOB_READ_WRITE_TOKEN?.trim() || env.BLOB_STORE_ID?.trim(),
  );
}

/** True when an Azure Blob Storage account is configured. */
export function hasAzureStorageConfig(env: EnvSource = process.env): boolean {
  return Boolean(
    readEnv(env, "AZURE_STORAGE_ACCOUNT_URL") ||
    readEnv(env, "AZURE_STORAGE_CONNECTION_STRING"),
  );
}

/**
 * - "azure": Azure Blob Storage. Chosen automatically once
 *   AZURE_STORAGE_ACCOUNT_URL (or AZURE_STORAGE_CONNECTION_STRING) is set.
 * - "blob": Vercel Blob. Chosen automatically once a Blob store is connected
 *   to the project, and always on Vercel, where there is no disk to keep
 *   files on.
 * - "local": files on this machine's disk. The default everywhere else.
 *
 * STORAGE_DRIVER overrides the choice.
 */
export function resolveStorageDriver(
  env: EnvSource = process.env,
): StorageDriver {
  const configuredDriver = env.STORAGE_DRIVER?.trim().toLowerCase();

  if (
    configuredDriver === "azure" ||
    configuredDriver === "blob" ||
    configuredDriver === "local"
  ) {
    return configuredDriver;
  }

  if (configuredDriver) {
    throw new Error(
      `Unknown STORAGE_DRIVER "${configuredDriver}". Use "azure", "blob" or "local", or leave it unset.`,
    );
  }

  if (hasAzureStorageConfig(env)) {
    return "azure";
  }

  return hasBlobCredentials(env) || env.VERCEL === "1" ? "blob" : "local";
}

/**
 * True when the browser can send a PDF straight to storage instead of
 * through the app. Vercel caps a request to the app at 4.5 MB, far below the
 * upload limit, so on Vercel Blob this is the only way a larger PDF gets in.
 */
export function supportsDirectUploads(env: EnvSource = process.env): boolean {
  return resolveStorageDriver(env) === "blob";
}
