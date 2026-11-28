import { type BackupStore, createVercelBlobStore } from "./backup.ts";
import { createS3BackupStore, r2Endpoint } from "./backup-s3.ts";
import { readEnv, type EnvSource } from "./utils/env.ts";

// Which stores scripts/restore-backup.ts reads the backup from and copies
// the files into, from the environment. Each side is Vercel Blob or a
// Cloudflare R2 bucket on its own, so a backup can also be restored into an
// install on the other platform.
//
//   Backup:   BACKUP_R2_BUCKET            or BACKUP_BLOB_READ_WRITE_TOKEN
//   Files:    R2_BUCKET                   or BLOB_READ_WRITE_TOKEN
//   R2 needs: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
//             (an R2 API token with access to the bucket or buckets), and
//             R2_JURISDICTION=eu for a bucket in the EU jurisdiction.
//             R2_ENDPOINT replaces the endpoint, for another S3-compatible
//             store or a test.

export class RestoreConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestoreConfigError";
  }
}

export type ChosenStore = { description: string; store: BackupStore };

function requireValue(env: EnvSource, name: string, why: string): string {
  const value = readEnv(env, name);

  if (!value) {
    throw new RestoreConfigError(
      `Set ${name} (${why}). See docs/backup-and-restore.md.`,
    );
  }

  return value;
}

function r2Store(env: EnvSource, bucket: string): ChosenStore {
  const why = `to reach the R2 bucket ${bucket}`;
  const endpoint =
    readEnv(env, "R2_ENDPOINT") ??
    r2Endpoint(
      requireValue(env, "R2_ACCOUNT_ID", why),
      readEnv(env, "R2_JURISDICTION"),
    );

  return {
    description: `R2 bucket ${bucket}`,
    store: createS3BackupStore({
      accessKeyId: requireValue(env, "R2_ACCESS_KEY_ID", why),
      bucket,
      endpoint,
      secretAccessKey: requireValue(env, "R2_SECRET_ACCESS_KEY", why),
    }),
  };
}

/** Where the backup is read from. */
export function backupStoreFromEnv(env: EnvSource = process.env): ChosenStore {
  const bucket = readEnv(env, "BACKUP_R2_BUCKET");

  if (bucket) {
    return r2Store(env, bucket);
  }

  const token = readEnv(env, "BACKUP_BLOB_READ_WRITE_TOKEN");

  if (!token) {
    throw new RestoreConfigError(
      "Set BACKUP_R2_BUCKET (an R2 backup bucket) or BACKUP_BLOB_READ_WRITE_TOKEN (a Vercel Blob backup store). See docs/backup-and-restore.md.",
    );
  }

  return {
    description: "the Vercel Blob backup store",
    store: createVercelBlobStore(token),
  };
}

/** Where the files are copied to: the new install's store. */
export function appStoreFromEnv(env: EnvSource = process.env): ChosenStore {
  const bucket = readEnv(env, "R2_BUCKET");

  if (bucket) {
    return r2Store(env, bucket);
  }

  const token = readEnv(env, "BLOB_READ_WRITE_TOKEN");

  if (!token) {
    throw new RestoreConfigError(
      "Set R2_BUCKET (the new install's R2 bucket) or BLOB_READ_WRITE_TOKEN (its Vercel Blob store), or pass --skip-files. See docs/backup-and-restore.md.",
    );
  }

  return {
    description: "the new install's Vercel Blob store",
    store: createVercelBlobStore(token),
  };
}
