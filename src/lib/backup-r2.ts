import { type Readable } from "node:stream";

import { type BackupStore } from "./backup.ts";

// The backup store (see backup.ts) on a Cloudflare R2 bucket, through a
// Worker binding: the source when the app's files are in R2, and the target,
// a second bucket kept for backups.

/** R2 needs every part but the last to be the same size, 5 MiB at least. */
const MULTIPART_PART_BYTES = 8 * 1024 * 1024;
const DELETE_BATCH = 1000;

// Only the parts of the R2 binding this uses. See
// https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
type R2UploadedPart = { etag: string; partNumber: number };

export type R2BackupBucket = {
  createMultipartUpload(
    key: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<{
    abort(): Promise<void>;
    complete(parts: R2UploadedPart[]): Promise<unknown>;
    uploadPart(partNumber: number, value: Uint8Array): Promise<R2UploadedPart>;
  }>;
  delete(keys: string | string[]): Promise<void>;
  get(key: string): Promise<{
    body: ReadableStream<Uint8Array>;
    httpMetadata?: { contentType?: string };
  } | null>;
  list(options: { cursor?: string; limit?: number; prefix?: string }): Promise<{
    cursor?: string;
    objects: { key: string; size: number; uploaded: Date }[];
    truncated: boolean;
  }>;
  put(
    key: string,
    value: Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
};

/**
 * Writes a stream of unknown length, as the gzipped database export is:
 * R2's put() needs the length up front, so the stream goes up in parts and
 * no more than one part is held in memory.
 */
async function putStream(
  bucket: R2BackupBucket,
  key: string,
  body: AsyncIterable<Uint8Array | string>,
  contentType: string,
): Promise<void> {
  const upload = await bucket.createMultipartUpload(key, {
    httpMetadata: { contentType },
  });
  const parts: R2UploadedPart[] = [];
  let pending = new Uint8Array(MULTIPART_PART_BYTES);
  let filled = 0;

  try {
    for await (const chunk of body) {
      let bytes =
        typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk;

      while (bytes.byteLength > 0) {
        const taken = Math.min(bytes.byteLength, MULTIPART_PART_BYTES - filled);

        pending.set(bytes.subarray(0, taken), filled);
        filled += taken;
        bytes = bytes.subarray(taken);

        if (filled === MULTIPART_PART_BYTES) {
          parts.push(await upload.uploadPart(parts.length + 1, pending));
          pending = new Uint8Array(MULTIPART_PART_BYTES);
          filled = 0;
        }
      }
    }

    // The last part may be short. An empty stream still needs one part.
    if (filled > 0 || parts.length === 0) {
      parts.push(
        await upload.uploadPart(parts.length + 1, pending.slice(0, filled)),
      );
    }

    await upload.complete(parts);
  } catch (error) {
    await upload.abort().catch(() => undefined);
    throw error;
  }
}

export function createR2BackupStore(bucket: R2BackupBucket): BackupStore {
  return {
    async delete(pathnames) {
      for (let start = 0; start < pathnames.length; start += DELETE_BATCH) {
        await bucket.delete(pathnames.slice(start, start + DELETE_BATCH));
      }
    },
    async get(pathname) {
      const object = await bucket.get(pathname);

      if (!object) {
        return null;
      }

      return {
        contentType:
          object.httpMetadata?.contentType ?? "application/octet-stream",
        stream: object.body,
      };
    },
    async list({ cursor, prefix }) {
      const page = await bucket.list({ cursor, limit: 1000, prefix });

      return {
        blobs: page.objects.map((object) => ({
          pathname: object.key,
          size: object.size,
          uploadedAt: object.uploaded,
        })),
        cursor: page.cursor,
        hasMore: page.truncated,
      };
    },
    async put(pathname, body, { contentType }) {
      if (typeof body === "string" || body instanceof Uint8Array) {
        await bucket.put(pathname, body, { httpMetadata: { contentType } });
        return;
      }

      await putStream(
        bucket,
        pathname,
        body as AsyncIterable<Uint8Array> | Readable,
        contentType,
      );
    },
  };
}
