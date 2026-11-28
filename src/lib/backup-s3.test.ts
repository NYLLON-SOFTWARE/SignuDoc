import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";

import { FILES_PREFIX, restoreFiles } from "./backup.ts";
import {
  createS3BackupStore,
  parseListObjectsV2,
  r2Endpoint,
} from "./backup-s3.ts";
import {
  appStoreFromEnv,
  backupStoreFromEnv,
  RestoreConfigError,
} from "./backup-stores.ts";
import { startFakeS3, type FakeS3 } from "./s3-test-support.ts";

async function withFakeS3(
  run: (s3: FakeS3) => Promise<void>,
  options?: { pageSize?: number },
) {
  const s3 = await startFakeS3(options);

  try {
    await run(s3);
  } finally {
    await s3.close();
  }
}

function storeFor(s3: FakeS3, bucket: string) {
  return createS3BackupStore({
    accessKeyId: "test-key",
    bucket,
    endpoint: s3.endpoint,
    secretAccessKey: "test-secret",
  });
}

test("R2's S3 endpoint is the account's, or its jurisdiction's", () => {
  assert.equal(r2Endpoint("abc123"), "https://abc123.r2.cloudflarestorage.com");
  assert.equal(
    r2Endpoint("abc123", "EU"),
    "https://abc123.eu.r2.cloudflarestorage.com",
  );
});

test("an S3 backup store writes, reads, lists and deletes, with awkward keys", async () => {
  await withFakeS3(async (s3) => {
    const store = storeFor(s3, "signudoc-backups");
    const keys = [
      "files/users/a/envelopes/b/final.pdf",
      "files/users/a/Contract & Notes (v2).pdf",
      "files/users/a/契約書 100%.pdf",
    ];

    for (const [index, key] of keys.entries()) {
      await store.put(key, Buffer.from(`body ${String(index)}`), {
        contentType: "application/pdf",
      });
    }

    await store.put("manifest.json", "{}", {
      contentType: "application/json",
    });

    const listed = await store.list({ prefix: FILES_PREFIX });

    assert.deepEqual(
      listed.blobs.map((blob) => blob.pathname).sort(),
      [...keys].sort(),
    );
    assert.equal(listed.hasMore, false);
    assert.ok(listed.blobs.every((blob) => blob.size === 6));

    const found = await store.get(keys[2]!);

    assert.equal(found?.contentType, "application/pdf");
    assert.equal(await new Response(found!.stream).text(), "body 2");
    assert.equal(await store.get("files/missing.pdf"), null);

    await store.delete([keys[0]!, "files/never-there.pdf"]);

    assert.equal(await store.get(keys[0]!), null);
    assert.equal(s3.objects.size, 3);
  });
});

test("an S3 backup store follows the listing across pages", async () => {
  await withFakeS3(
    async (s3) => {
      const store = storeFor(s3, "bucket");

      for (let index = 0; index < 5; index += 1) {
        await store.put(`files/${String(index)}.pdf`, "x", {
          contentType: "application/pdf",
        });
      }

      const first = await store.list({ prefix: "files/" });

      assert.equal(first.blobs.length, 2);
      assert.equal(first.hasMore, true);

      const second = await store.list({
        cursor: first.cursor,
        prefix: "files/",
      });

      assert.deepEqual(
        second.blobs.map((blob) => blob.pathname),
        ["files/2.pdf", "files/3.pdf"],
      );
    },
    { pageSize: 2 },
  );
});

test("an S3 backup store sends a stream's whole body, and says why a request failed", async () => {
  await withFakeS3(async (s3) => {
    const store = storeFor(s3, "bucket");

    await store.put(
      "files/a.pdf",
      Readable.from([Buffer.from("he"), Buffer.from("llo")]),
      {
        contentType: "application/pdf",
      },
    );
    await store.put("files/b.pdf", new Blob(["web stream"]).stream(), {
      contentType: "application/pdf",
    });

    assert.equal(
      s3.objects.get("bucket/files/a.pdf")?.body.toString(),
      "hello",
    );
    assert.equal(
      s3.objects.get("bucket/files/b.pdf")?.body.toString(),
      "web stream",
    );

    s3.failNext(403, "AccessDenied");

    await assert.rejects(store.list({}), /403 AccessDenied/);
  });
});

test("restoring files copies a backup in R2 into a new install's R2 bucket", async () => {
  await withFakeS3(async (s3) => {
    const backup = storeFor(s3, "signudoc-backups");
    const app = storeFor(s3, "signudoc-files");

    await backup.put("files/users/a/one.pdf", "one", {
      contentType: "application/pdf",
    });
    await backup.put("files/users/a/two.png", "two", {
      contentType: "image/png",
    });
    await backup.put("database/2026-11-28T00-00-00-000Z.ndjson.gz", "db", {
      contentType: "application/gzip",
    });

    const first = await restoreFiles({ source: backup, target: app });

    assert.deepEqual(first, { copied: 2, failures: [], skipped: 0 });
    assert.equal(
      s3.objects.get("signudoc-files/users/a/two.png")?.contentType,
      "image/png",
    );

    // A second run finds them there and copies nothing.
    assert.deepEqual(await restoreFiles({ source: backup, target: app }), {
      copied: 0,
      failures: [],
      skipped: 2,
    });
  });
});

test("a ListObjectsV2 answer is read with its escapes undone", () => {
  const parsed = parseListObjectsV2(
    "<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>files/a &amp; b &#x5951;.pdf</Key><LastModified>2026-11-28T01:02:03.000Z</LastModified><Size>42</Size></Contents></ListBucketResult>",
  );

  assert.deepEqual(parsed.blobs, [
    {
      pathname: "files/a & b 契.pdf",
      size: 42,
      uploadedAt: new Date("2026-11-28T01:02:03.000Z"),
    },
  ]);
  assert.equal(parsed.hasMore, false);
  assert.equal(parsed.cursor, undefined);
});

test("the restore reads each side from Blob or R2, and names what is missing", () => {
  const r2 = {
    R2_ACCESS_KEY_ID: "key",
    R2_ACCOUNT_ID: "account",
    R2_SECRET_ACCESS_KEY: "secret",
  };

  assert.equal(
    backupStoreFromEnv({ ...r2, BACKUP_R2_BUCKET: "signudoc-backups" })
      .description,
    "R2 bucket signudoc-backups",
  );
  assert.equal(
    backupStoreFromEnv({ BACKUP_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x_y" })
      .description,
    "the Vercel Blob backup store",
  );
  // A Vercel backup can go into an install on Cloudflare.
  assert.equal(
    appStoreFromEnv({ ...r2, R2_BUCKET: "signudoc-files" }).description,
    "R2 bucket signudoc-files",
  );

  assert.throws(() => backupStoreFromEnv({}), RestoreConfigError);
  assert.throws(
    () => appStoreFromEnv({ R2_BUCKET: "signudoc-files" }),
    /R2_ACCOUNT_ID/,
  );
  assert.throws(
    () =>
      appStoreFromEnv({
        R2_ACCOUNT_ID: "account",
        R2_BUCKET: "signudoc-files",
      }),
    /R2_ACCESS_KEY_ID/,
  );
});
