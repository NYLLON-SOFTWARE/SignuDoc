// A stand-in for Cloudflare Turnstile, for the end-to-end test with
// E2E_TURNSTILE=1: the browser script (/turnstile/v0/api.js) and the
// Siteverify API (/turnstile/v0/siteverify). The app is pointed at it with
// TURNSTILE_SCRIPT_URL and TURNSTILE_VERIFY_URL.
//
// The script hands out a new token each time it is run; Siteverify accepts
// each one once, with the right secret, as Turnstile does. GET /stats says
// how many it accepted and refused, for the test to check.

import { createServer } from "node:http";

const port = Number(process.env.E2E_TURNSTILE_PORT ?? 3103);
const secret = process.env.E2E_TURNSTILE_SECRET ?? "e2e-turnstile-secret";
const spent = new Set<string>();
const stats = { accepted: 0, refused: 0 };

const script = `(() => {
  const source = document.currentScript && document.currentScript.src;
  const onload = source ? new URL(source).searchParams.get("onload") : null;
  const widgets = {};
  let next = 0;

  window.turnstile = {
    render(container, options) {
      next += 1;
      widgets["w" + next] = options;
      return "w" + next;
    },
    execute(id) {
      const options = widgets[id];
      const token = "e2e-pass-" + crypto.randomUUID();
      setTimeout(() => options.callback(token), 20);
    },
    reset() {},
  };

  if (onload && typeof window[onload] === "function") window[onload]();
})();`;

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://stand-in");

  if (request.method === "GET" && url.pathname === "/health") {
    response.end("ok");
    return;
  }

  if (request.method === "GET" && url.pathname === "/stats") {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(stats));
    return;
  }

  if (request.method === "GET" && url.pathname === "/turnstile/v0/api.js") {
    response.setHeader("content-type", "text/javascript");
    response.end(script);
    return;
  }

  if (
    request.method === "POST" &&
    url.pathname === "/turnstile/v0/siteverify"
  ) {
    let body = "";

    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      const form = new URLSearchParams(body);
      const token = form.get("response") ?? "";
      let result: { "error-codes"?: string[]; success: boolean };

      if (form.get("secret") !== secret) {
        result = { "error-codes": ["invalid-input-secret"], success: false };
      } else if (!token.startsWith("e2e-pass-")) {
        result = { "error-codes": ["invalid-input-response"], success: false };
      } else if (spent.has(token)) {
        result = { "error-codes": ["timeout-or-duplicate"], success: false };
      } else {
        spent.add(token);
        result = { success: true };
      }

      stats[result.success ? "accepted" : "refused"] += 1;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(result));
    });
    return;
  }

  response.statusCode = 404;
  response.end();
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[turnstile stand-in] listening on ${String(port)}`);
});
