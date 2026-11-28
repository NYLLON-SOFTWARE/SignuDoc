import {
  type BackupStore,
  createVercelBlobStore,
  isBackupStoreTheAppStore,
  readBackupKeepDays,
  readBackupSettings,
} from "./backup.ts";
import { createR2BackupStore, type R2BackupBucket } from "./backup-r2.ts";
import { getPlatformBinding } from "./platform/runtime.ts";
import { resolveStorageDriver } from "./services/storage/driver.ts";
import { r2BucketBindingName } from "./services/storage/r2.ts";
import { type EnvSource } from "./utils/env.ts";

// Where the daily backup (backup.ts) copies from and to, for the store the
// app's files are kept in.
//
// - Vercel Blob: a second Blob store, by BACKUP_BLOB_READ_WRITE_TOKEN.
// - Cloudflare R2: a second bucket, bound to the Worker as SIGNUDOC_BACKUPS
//   (or the binding BACKUP_R2_BUCKET_BINDING names).
// - Local disk: not covered. Back up the disk and the database instead.

export const DEFAULT_R2_BACKUP_BINDING = "SIGNUDOC_BACKUPS";

export type BackupPlan =
  | { keepDays: number; source: BackupStore; target: BackupStore }
  | { misconfigured: string };

/** The backup to run, a reason it cannot run, or null when none is set up. */
export function resolveBackupPlan(
  env: EnvSource = process.env,
): BackupPlan | null {
  switch (resolveStorageDriver(env)) {
    case "blob": {
      const settings = readBackupSettings(env);

      if (!settings) {
        return null;
      }

      if (isBackupStoreTheAppStore(settings, env)) {
        return {
          misconfigured:
            "BACKUP_BLOB_READ_WRITE_TOKEN is for the app's own Blob store. Make a second store for backups and use its token.",
        };
      }

      return {
        keepDays: settings.keepDays,
        source: createVercelBlobStore(),
        target: createVercelBlobStore(settings.token),
      };
    }
    case "r2": {
      const targetBinding =
        env.BACKUP_R2_BUCKET_BINDING?.trim() || DEFAULT_R2_BACKUP_BINDING;
      const sourceBinding = r2BucketBindingName(env);
      const target = getPlatformBinding<R2BackupBucket>(targetBinding);
      const source = getPlatformBinding<R2BackupBucket>(sourceBinding);

      if (!target || !source) {
        return null;
      }

      // Two bindings can still name the same bucket; wrangler.jsonc is the
      // place to check that. This catches the plain mistake.
      if (targetBinding === sourceBinding) {
        return {
          misconfigured: `The backup bucket binding (${targetBinding}) is the app's own bucket. Bind a second bucket for backups.`,
        };
      }

      return {
        keepDays: readBackupKeepDays(env),
        source: createR2BackupStore(source),
        target: createR2BackupStore(target),
      };
    }
    case "local":
      return null;
  }
}
