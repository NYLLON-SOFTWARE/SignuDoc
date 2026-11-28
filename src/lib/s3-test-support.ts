import { createHash } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { type AddressInfo } from "node:net";

// A stand-in for an S3-compatible store (R2's S3 API), for tests: the
// calls backup-s3.ts makes (ListObjectsV2, GetObject, PutObject,
// DeleteObject), path-style, in memory.
//
// It checks what the client is responsible for: every request carries a
// SigV4 Authorization header scoped to the "auto" region and "s3", and the
// payload hash it declares is the hash of the body sent. It does not
// recompute the signature itself.

type StoredObject = { body: Buffer; contentType: string; lastModified: Date };

export type FakeS3 = {
  close(): Promise<void>;
  endpoint: string;
  /** "bucket/key" -> object. */
  objects: Map<string, StoredObject>;
  requests: { method: string; path: string }[];
  /** Makes the next request answer with this status and S3 error code. */
  failNext(status: number, code: string): void;
};

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function errorXml(code: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code} (fake)</Message></Error>`;
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks);
}

export async function startFakeS3({
  pageSize = 1000,
}: { pageSize?: number } = {}): Promise<FakeS3> {
  const objects = new Map<string, StoredObject>();
  const requests: { method: string; path: string }[] = [];
  let failure: { code: string; status: number } | null = null;

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://fake");
      const body = await readBody(request);
      const [, bucket = "", ...keyParts] = url.pathname.split("/");
      const key = keyParts.map(decodeURIComponent).join("/");
      const method = request.method ?? "GET";

      requests.push({ method, path: url.pathname });

      const answer = (status: number, text = "", type = "application/xml") => {
        response.statusCode = status;
        response.setHeader("content-type", type);
        response.end(text);
      };

      const authorization = String(request.headers.authorization ?? "");
      const declaredHash = String(
        request.headers["x-amz-content-sha256"] ?? "",
      );

      if (
        !/^AWS4-HMAC-SHA256 Credential=[^/]+\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=[^,]+, Signature=[0-9a-f]{64}$/.test(
          authorization,
        ) ||
        !request.headers["x-amz-date"]
      ) {
        answer(403, errorXml("SignatureDoesNotMatch"));
        return;
      }

      if (
        declaredHash !== "UNSIGNED-PAYLOAD" &&
        declaredHash !== createHash("sha256").update(body).digest("hex")
      ) {
        answer(400, errorXml("XAmzContentSHA256Mismatch"));
        return;
      }

      if (failure) {
        const { code, status } = failure;

        failure = null;
        answer(status, errorXml(code));
        return;
      }

      if (
        method === "GET" &&
        !key &&
        url.searchParams.get("list-type") === "2"
      ) {
        const prefix = url.searchParams.get("prefix") ?? "";
        const after = url.searchParams.get("continuation-token");
        const startAfter = after ? Buffer.from(after, "base64").toString() : "";
        const max = Math.min(
          pageSize,
          Number(url.searchParams.get("max-keys") ?? "1000"),
        );
        const keys = [...objects.keys()]
          .filter((name) => name.startsWith(`${bucket}/`))
          .map((name) => name.slice(bucket.length + 1))
          .filter((name) => name.startsWith(prefix) && name > startAfter)
          .sort();
        const page = keys.slice(0, max);
        const truncated = keys.length > page.length;

        answer(
          200,
          `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${escapeXml(bucket)}</Name><Prefix>${escapeXml(prefix)}</Prefix><KeyCount>${String(page.length)}</KeyCount><MaxKeys>${String(max)}</MaxKeys><IsTruncated>${String(truncated)}</IsTruncated>${page
            .map((name) => {
              const object = objects.get(`${bucket}/${name}`)!;

              return `<Contents><Key>${escapeXml(name)}</Key><LastModified>${object.lastModified.toISOString()}</LastModified><ETag>"x"</ETag><Size>${String(object.body.length)}</Size><StorageClass>STANDARD</StorageClass></Contents>`;
            })
            .join(
              "",
            )}${truncated ? `<NextContinuationToken>${Buffer.from(page.at(-1)!).toString("base64")}</NextContinuationToken>` : ""}</ListBucketResult>`,
        );
        return;
      }

      const name = `${bucket}/${key}`;

      if (method === "PUT") {
        objects.set(name, {
          body,
          contentType: String(
            request.headers["content-type"] ?? "application/octet-stream",
          ),
          lastModified: new Date(),
        });
        answer(200, "");
        return;
      }

      if (method === "GET") {
        const object = objects.get(name);

        if (!object) {
          answer(404, errorXml("NoSuchKey"));
          return;
        }

        response.statusCode = 200;
        response.setHeader("content-type", object.contentType);
        response.setHeader("content-length", String(object.body.length));
        response.end(object.body);
        return;
      }

      if (method === "DELETE") {
        // S3 answers 204 whether or not the key was there.
        objects.delete(name);
        response.statusCode = 204;
        response.end();
        return;
      }

      answer(405, errorXml("MethodNotAllowed"));
    })();
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const { port } = server.address() as AddressInfo;

  return {
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
    endpoint: `http://127.0.0.1:${String(port)}`,
    failNext(status, code) {
      failure = { code, status };
    },
    objects,
    requests,
  };
}
