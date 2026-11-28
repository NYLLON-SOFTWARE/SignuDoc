import assert from "node:assert/strict";
import { test } from "node:test";

import { auditEventRecordSchema } from "../schemas/envelope.ts";
import {
  getClientIpAddress,
  getClientIpHeaderNames,
  getRequestUserAgent,
} from "./request.ts";

const onVercel = { VERCEL: "1" };
const elsewhere = {};

test("on Vercel, the address Vercel wrote wins over one the visitor could have sent", () => {
  const headers = new Headers({
    "cf-connecting-ip": "198.51.100.9",
    "x-forwarded-for": "198.51.100.7",
    "x-real-ip": "203.0.113.5",
    "x-vercel-forwarded-for": "203.0.113.5",
  });

  assert.equal(getClientIpAddress(headers, onVercel), "203.0.113.5");
  assert.equal(
    getClientIpAddress(
      new Headers({
        "x-forwarded-for": "198.51.100.7",
        "x-real-ip": "203.0.113.5",
      }),
      onVercel,
    ),
    "203.0.113.5",
  );
});

test("off Vercel, Vercel's header means nothing and the proxy headers are used", () => {
  const headers = new Headers({
    "x-forwarded-for": "198.51.100.7, 10.0.0.1",
    "x-vercel-forwarded-for": "203.0.113.5",
  });

  assert.equal(getClientIpAddress(headers, elsewhere), "198.51.100.7");
  assert.equal(
    getClientIpAddress(
      new Headers({ "cf-connecting-ip": "198.51.100.9" }),
      elsewhere,
    ),
    "198.51.100.9",
  );
  assert.equal(
    getClientIpHeaderNames(elsewhere).includes("x-vercel-forwarded-for"),
    false,
  );
});

test("on Cloudflare Workers, the address Cloudflare's edge wrote wins", () => {
  // CF-Connecting-IP is set by the edge, which overwrites any the visitor
  // sent; X-Forwarded-For can carry whatever the visitor put in it.
  const headers = new Headers({
    "cf-connecting-ip": "203.0.113.5",
    "x-forwarded-for": "198.51.100.66",
    "x-real-ip": "198.51.100.67",
  });

  assert.equal(
    getClientIpAddress(headers, elsewhere, "cloudflare"),
    "203.0.113.5",
  );
  assert.deepEqual(getClientIpHeaderNames(elsewhere, "cloudflare"), [
    "cf-connecting-ip",
    "x-forwarded-for",
    "x-real-ip",
  ]);
  // Without it (a request from inside the Worker, or local development),
  // X-Forwarded-For is still read from its end.
  assert.equal(
    getClientIpAddress(
      new Headers({ "x-forwarded-for": "1.2.3.4, 198.51.100.7" }),
      elsewhere,
      "cloudflare",
    ),
    "198.51.100.7",
  );
});

test("on a server of its own, a CF-Connecting-IP the visitor sent does not beat the proxy's headers", () => {
  // The server may be reachable without going through Cloudflare, so the
  // header proves nothing there.
  assert.equal(
    getClientIpAddress(
      new Headers({
        "cf-connecting-ip": "198.51.100.66",
        "x-forwarded-for": "203.0.113.5",
      }),
      elsewhere,
      "other",
    ),
    "203.0.113.5",
  );
});

test("off Vercel, addresses a visitor puts at the start of X-Forwarded-For do not count", () => {
  const read = (value: string) =>
    getClientIpAddress(new Headers({ "x-forwarded-for": value }), elsewhere);

  // A reverse proxy adds the address it saw at the end.
  assert.equal(read("1.2.3.4, 198.51.100.7"), "198.51.100.7");
  // The install's own proxies on a private network are passed over.
  assert.equal(read("1.2.3.4, 198.51.100.7, 10.0.0.1"), "198.51.100.7");
  assert.equal(read("198.51.100.7, 172.16.0.2, fd00::1"), "198.51.100.7");
  // Nothing but private addresses: the first, as before.
  assert.equal(read("192.168.1.20, 10.0.0.1"), "192.168.1.20");
  // On Vercel, Vercel's own header decides, and the list is not read.
  assert.equal(
    getClientIpAddress(
      new Headers({
        "x-forwarded-for": "1.2.3.4, 198.51.100.7",
        "x-vercel-forwarded-for": "203.0.113.5",
      }),
      onVercel,
    ),
    "203.0.113.5",
  );
});

test("an empty header is passed over, and no header at all gives no address", () => {
  assert.equal(
    getClientIpAddress(
      new Headers({ "x-forwarded-for": " ", "x-real-ip": "203.0.113.5" }),
      elsewhere,
    ),
    "203.0.113.5",
  );
  assert.equal(getClientIpAddress(new Headers(), onVercel), null);
});

test("a user agent header with no value counts as no user agent", () => {
  assert.equal(getRequestUserAgent(new Headers()), null);
  assert.equal(getRequestUserAgent(new Headers({ "user-agent": "" })), null);
  assert.equal(getRequestUserAgent(new Headers({ "user-agent": "  " })), null);
  assert.equal(
    getRequestUserAgent(new Headers({ "user-agent": " curl/8.5.0 " })),
    "curl/8.5.0",
  );
});

test("the audit schema accepts what an empty user agent header gives", () => {
  const userAgent = getRequestUserAgent(new Headers({ "user-agent": "" }));

  assert.ok(
    auditEventRecordSchema.shape.userAgent.safeParse(userAgent).success,
  );
});
