import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";

import { createR2BackupStore, type R2BackupBucket } from "./backup-r2.ts";

// An in-memory stand-in for an R2 bucket binding, with multipart uploads.
function createFakeBucket() {
  const objects = new Map<string, { body: Uint8Array; contentType?: string }>();
  const partSizes: number[] = [];
  const bucket: R2BackupBucket = {
    async createMultipartUpload(key, options) {
      const parts = new Map<number, Uint8Array>();

      return {
        async abort() {},
        async complete(uploaded) {
          const ordered = uploaded
            .map((part) => parts.get(part.partNumber)!)
            .filter(Boolean);
          const total = ordered.reduce((sum, part) => sum + part.length, 0);
          const body = new Uint8Array(total);
          let offset = 0;

          for (const part of ordered) {
            body.set(part, offset);
            offset += part.length;
          }

          objects.set(key, {
            body,
            contentType: options?.httpMetadata?.contentType,
          });
        },
        async uploadPart(partNumber, value) {
          parts.set(partNumber, value.slice());
          partSizes.push(value.byteLength);

          return { etag: `p${String(partNumber)}`, partNumber };
        },
      };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        objects.delete(key);
      }
    },
    async get(key) {
      const object = objects.get(key);

      return object
        ? {
            body: new Blob([object.body.slice()]).stream(),
            httpMetadata: { contentType: object.contentType },
          }
        : null;
    },
    async list({ prefix = "" }) {
      return {
        objects: [...objects.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, object]) => ({
            key,
            size: object.body.length,
            uploaded: new Date(0),
          })),
        truncated: false,
      };
    },
    async put(key, value, options) {
      objects.set(key, {
        body:
          typeof value === "string" ? new TextEncoder().encode(value) : value,
        contentType: options?.httpMetadata?.contentType,
      });
    },
  };

  return { bucket, objects, partSizes };
}

test("an R2 backup store writes a stream of unknown length in equal parts", async () => {
  const { bucket, objects, partSizes } = createFakeBucket();
  const store = createR2BackupStore(bucket);
  const chunk = new Uint8Array(3 * 1024 * 1024).fill(7);
  // 20 MiB in 3 MiB chunks: two full 8 MiB parts and a 4 MiB tail.
  const chunks = [
    ...Array.from({ length: 6 }, () => chunk),
    chunk.slice(0, 2 * 1024 * 1024),
  ];

  await store.put("database/x.ndjson.gz", Readable.from(chunks), {
    contentType: "application/gzip",
  });

  assert.deepEqual(partSizes, [
    8 * 1024 * 1024,
    8 * 1024 * 1024,
    4 * 1024 * 1024,
  ]);
  assert.equal(
    objects.get("database/x.ndjson.gz")!.body.length,
    20 * 1024 * 1024,
  );
  assert.equal(
    objects.get("database/x.ndjson.gz")!.contentType,
    "application/gzip",
  );
});

test("an R2 backup store lists, reads and deletes what it wrote", async () => {
  const { bucket } = createFakeBucket();
  const store = createR2BackupStore(bucket);

  await store.put("files/a.pdf", Buffer.from("a"), {
    contentType: "application/pdf",
  });
  await store.put("manifest.json", "{}", { contentType: "application/json" });

  const listed = await store.list({ prefix: "files/" });

  assert.deepEqual(
    listed.blobs.map((blob) => blob.pathname),
    ["files/a.pdf"],
  );
  assert.equal(listed.hasMore, false);

  const found = await store.get("files/a.pdf");

  assert.equal(found?.contentType, "application/pdf");
  assert.equal(await new Response(found!.stream).text(), "a");

  await store.delete(["files/a.pdf", "manifest.json"]);

  assert.equal(await store.get("files/a.pdf"), null);
});
