import assert from "node:assert/strict";
import { test } from "node:test";

import { ServiceConfigurationError } from "../service-config.ts";
import { resolveStorageDriver, supportsDirectUploads } from "./driver.ts";
import { createR2StorageService, type R2BucketLike } from "./r2.ts";
import { StorageObjectNotFoundError } from "./types.ts";

type Stored = { body: Uint8Array; contentType?: string };

// An in-memory stand-in for an R2 bucket binding. It honours the one
// condition the driver sends, If-None-Match: *, the way R2 does: put()
// returns null and leaves the object alone.
function createFakeBucket() {
  const objects = new Map<string, Stored>();
  const bucket: R2BucketLike = {
    async delete(key) {
      objects.delete(key);
    },
    async get(key) {
      const object = objects.get(key);

      if (!object) {
        return null;
      }

      return {
        arrayBuffer: async () => object.body.slice().buffer,
        body: new Blob([object.body.slice()]).stream(),
        etag: "etag",
        httpMetadata: { contentType: object.contentType },
        size: object.body.byteLength,
      };
    },
    async head(key) {
      const object = objects.get(key);

      return object
        ? {
            etag: "etag",
            httpMetadata: { contentType: object.contentType },
            size: object.body.byteLength,
          }
        : null;
    },
    async put(key, value, options) {
      if (options?.onlyIf?.get("If-None-Match") === "*" && objects.has(key)) {
        return null;
      }

      const body = new Uint8Array(
        ArrayBuffer.isView(value)
          ? value.buffer.slice(
              value.byteOffset,
              value.byteOffset + value.byteLength,
            )
          : value,
      );

      objects.set(key, {
        body,
        contentType: options?.httpMetadata?.contentType,
      });

      return { etag: "etag", size: body.byteLength };
    },
  };

  return { bucket, objects };
}

test("R2 storage writes, reads, streams, heads and deletes an object", async () => {
  const { bucket } = createFakeBucket();
  const storage = createR2StorageService({ bucket, env: {} });
  const body = new TextEncoder().encode("%PDF-1.7 hello");

  await storage.putObject({
    body,
    contentType: "application/pdf",
    key: "/envelopes/a/original.pdf",
  });

  const read = await storage.getObject("envelopes/a/original.pdf");

  assert.deepEqual(read.body, body);
  assert.equal(read.contentType, "application/pdf");
  assert.equal(read.bucketName, "SIGNUDOC_FILES");

  const streamed = await storage.getObjectStream("envelopes/a/original.pdf");

  assert.deepEqual(
    new Uint8Array(await new Response(streamed.stream).arrayBuffer()),
    body,
  );
  assert.equal(streamed.contentLength, body.byteLength);

  const head = await storage.headObject("envelopes/a/original.pdf");

  assert.equal(head.exists, true);
  assert.equal(head.contentLength, body.byteLength);

  await storage.deleteObject("envelopes/a/original.pdf");

  assert.equal(
    (await storage.headObject("envelopes/a/original.pdf")).exists,
    false,
  );
  await assert.rejects(
    storage.getObject("envelopes/a/original.pdf"),
    StorageObjectNotFoundError,
  );
});

test("R2 storage keeps the first of two writes with keepExisting, and replaces without it", async () => {
  const { bucket, objects } = createFakeBucket();
  const storage = createR2StorageService({ bucket, env: {} });
  const encode = (text: string) => new TextEncoder().encode(text);

  await Promise.all([
    storage.putObject({
      body: encode("first"),
      contentType: "text/plain",
      key: "k",
      keepExisting: true,
    }),
    storage.putObject({
      body: encode("second"),
      contentType: "text/plain",
      key: "k",
      keepExisting: true,
    }),
  ]);

  assert.equal(new TextDecoder().decode(objects.get("k")!.body), "first");

  await storage.putObject({
    body: encode("third"),
    contentType: "text/plain",
    key: "k",
  });

  assert.equal(new TextDecoder().decode(objects.get("k")!.body), "third");
});

test("R2 storage reports a missing bucket binding as a configuration error", async () => {
  const storage = createR2StorageService({ env: {} });

  await assert.rejects(storage.headObject("k"), ServiceConfigurationError);
});

test("STORAGE_DRIVER=r2 selects R2, which uploads through the app", () => {
  assert.equal(resolveStorageDriver({ STORAGE_DRIVER: "r2" }), "r2");
  assert.equal(supportsDirectUploads({ STORAGE_DRIVER: "r2" }), false);
  // Off Workers, with nothing configured, local disk is still the default.
  assert.equal(resolveStorageDriver({}), "local");
  // On Workers, which have no disk, R2 is.
  assert.equal(resolveStorageDriver({}, true), "r2");
  assert.equal(resolveStorageDriver({ STORAGE_DRIVER: "blob" }, true), "blob");
});
