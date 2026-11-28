import { type Readable } from "node:stream";

import { AwsClient } from "aws4fetch";

import { type BackupBlob, type BackupStore } from "./backup.ts";

// The backup store (see backup.ts) on an S3-compatible bucket, for code that
// runs outside a Worker: scripts/restore-backup.ts reads an R2 backup bucket
// and fills an R2 files bucket this way. (Inside the Worker the backup uses
// the R2 bindings instead: backup-r2.ts.)
//
// Requests are signed with AWS Signature Version 4 by aws4fetch. R2 takes
// path-style URLs (https://<account>.r2.cloudflarestorage.com/<bucket>/<key>)
// and the region "auto".
// https://developers.cloudflare.com/r2/api/s3/api/

export type S3BackupStoreOptions = {
  accessKeyId: string;
  bucket: string;
  /** The S3 endpoint, without the bucket. See r2Endpoint. */
  endpoint: string;
  /** "auto" for R2. */
  region?: string;
  secretAccessKey: string;
};

/**
 * The S3 endpoint of an account's R2 buckets. `jurisdiction` is "eu" or
 * "fedramp" for a bucket created in that jurisdiction, which has an endpoint
 * of its own.
 */
export function r2Endpoint(accountId: string, jurisdiction?: string): string {
  const scope = jurisdiction?.trim().toLowerCase();

  return `https://${accountId.trim()}${scope ? `.${scope}` : ""}.r2.cloudflarestorage.com`;
}

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
};

function unescapeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (entity, name: string) => {
      if (name.startsWith("#x") || name.startsWith("#X")) {
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      }

      if (name.startsWith("#")) {
        return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
      }

      return XML_ENTITIES[name] ?? entity;
    },
  );
}

/** The text of the first <tag> in `xml`, unescaped, or null. */
function element(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);

  return match ? unescapeXml(match[1]!) : null;
}

/** Reads a ListObjectsV2 answer. */
export function parseListObjectsV2(xml: string): {
  blobs: BackupBlob[];
  cursor?: string;
  hasMore: boolean;
} {
  const blobs: BackupBlob[] = [];

  for (const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const entry = match[1]!;
    const pathname = element(entry, "Key");

    if (pathname === null) {
      continue;
    }

    blobs.push({
      pathname,
      size: Number(element(entry, "Size") ?? "0"),
      uploadedAt: new Date(element(entry, "LastModified") ?? 0),
    });
  }

  const hasMore = element(xml, "IsTruncated") === "true";
  const cursor = element(xml, "NextContinuationToken") ?? undefined;

  return { blobs, cursor: hasMore ? cursor : undefined, hasMore };
}

/** A key as a URL path, each segment escaped. */
function keyPath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

/**
 * The whole body in memory. S3's PUT needs the length up front (and aws4fetch
 * hashes the payload), and the files a restore copies are documents of at
 * most a few tens of megabytes, copied one at a time.
 */
async function toBytes(
  body: ReadableStream<Uint8Array> | Readable | Buffer | string,
): Promise<Uint8Array> {
  if (typeof body === "string") {
    return new TextEncoder().encode(body);
  }

  if (body instanceof Uint8Array) {
    return body;
  }

  if (body instanceof ReadableStream) {
    return new Uint8Array(await new Response(body).arrayBuffer());
  }

  const chunks: Buffer[] = [];

  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }

  return Buffer.concat(chunks);
}

export function createS3BackupStore({
  accessKeyId,
  bucket,
  endpoint,
  region = "auto",
  secretAccessKey,
}: S3BackupStoreOptions): BackupStore {
  const client = new AwsClient({
    accessKeyId,
    region,
    secretAccessKey,
    service: "s3",
  });
  const bucketUrl = `${endpoint.replace(/\/+$/, "")}/${encodeURIComponent(bucket)}`;

  async function request(
    method: string,
    url: string,
    init: { body?: Uint8Array; headers?: Record<string, string> } = {},
    { allowNotFound = false }: { allowNotFound?: boolean } = {},
  ): Promise<Response | null> {
    const response = await client.fetch(url, {
      body: init.body ? new Uint8Array(init.body) : undefined,
      headers: init.headers,
      method,
    });

    if (allowNotFound && response.status === 404) {
      await response.body?.cancel();
      return null;
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      const code = element(text, "Code");
      const message = element(text, "Message");

      throw new Error(
        `${method} ${new URL(url).pathname} answered ${String(response.status)}${code ? ` ${code}` : ""}${message ? `: ${message}` : ""}`,
      );
    }

    return response;
  }

  return {
    async delete(pathnames) {
      for (const pathname of pathnames) {
        // A key that is already gone counts as deleted.
        const response = await request(
          "DELETE",
          `${bucketUrl}/${keyPath(pathname)}`,
          {},
          { allowNotFound: true },
        );

        await response?.body?.cancel();
      }
    },
    async get(pathname) {
      const response = await request(
        "GET",
        `${bucketUrl}/${keyPath(pathname)}`,
        {},
        { allowNotFound: true },
      );

      if (!response?.body) {
        return null;
      }

      return {
        contentType:
          response.headers.get("content-type") ?? "application/octet-stream",
        stream: response.body,
      };
    },
    async list({ cursor, prefix }) {
      const url = new URL(bucketUrl);

      url.searchParams.set("list-type", "2");
      url.searchParams.set("max-keys", "1000");

      if (prefix) {
        url.searchParams.set("prefix", prefix);
      }

      if (cursor) {
        url.searchParams.set("continuation-token", cursor);
      }

      const response = await request("GET", url.toString());

      return parseListObjectsV2(await response!.text());
    },
    async put(pathname, body, { contentType }) {
      const response = await request(
        "PUT",
        `${bucketUrl}/${keyPath(pathname)}`,
        {
          body: await toBytes(body),
          headers: { "content-type": contentType },
        },
      );

      await response?.body?.cancel();
    },
  };
}
