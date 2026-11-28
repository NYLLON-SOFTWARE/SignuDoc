// For the end-to-end test against Cloudflare Workers (E2E_TARGET=cloudflare):
// a Worker has no disk, so the app's capture email driver POSTs each message
// here (EMAIL_CAPTURE_URL) and this writes it into the outbox directory the
// test reads, exactly as the driver does itself on a Node server.

import { mkdir, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const port = Number(process.env.E2E_OUTBOX_PORT ?? 3102);
const outboxDir = process.env.E2E_OUTBOX_DIR;

if (!outboxDir) {
  throw new Error("E2E_OUTBOX_DIR is required.");
}

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.end("ok");
    return;
  }

  const fileName = path.basename(
    String(request.headers["x-capture-file-name"] ?? ""),
  );

  if (request.method !== "POST" || !fileName.endsWith(".json")) {
    response.statusCode = 400;
    response.end();
    return;
  }

  const chunks: Buffer[] = [];

  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    void (async () => {
      const filePath = path.join(outboxDir, fileName);

      // The outbox is wiped at the start of a run, after this has started.
      await mkdir(outboxDir, { recursive: true });
      await writeFile(`${filePath}.tmp`, Buffer.concat(chunks));
      await rename(`${filePath}.tmp`, filePath);
      response.statusCode = 204;
      response.end();
    })().catch((error: unknown) => {
      console.error("[outbox receiver]", error);
      response.statusCode = 500;
      response.end();
    });
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[outbox receiver] listening on ${String(port)}`);
});
