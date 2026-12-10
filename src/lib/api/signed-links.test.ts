import assert from "node:assert/strict";
import test from "node:test";

import { checkLink, signLink } from "./signed-links.ts";

const secret = "test-secret-0123456789-0123456789-abcdef";
const now = Date.UTC(2026, 11, 9);

test("a signed link is good for its path and person until it expires", () => {
  const url = signLink(
    new URL("https://sign.example.com/api/v1/uploads/u1"),
    "user-1",
    { now, secret },
  );

  assert.equal(checkLink(url, { now, secret }), "user-1");
  assert.equal(checkLink(url, { now: now + 11 * 60 * 1000, secret }), null);
  assert.equal(checkLink(url, { now, secret: `${secret}x` }), null);

  const otherPath = new URL(url);
  otherPath.pathname = "/api/v1/uploads/u2";
  assert.equal(checkLink(otherPath, { now, secret }), null);

  const otherUser = new URL(url);
  otherUser.searchParams.set("user", "user-2");
  assert.equal(checkLink(otherUser, { now, secret }), null);

  const later = new URL(url);
  later.searchParams.set(
    "expires",
    String(Number(url.searchParams.get("expires")) + 3600),
  );
  assert.equal(checkLink(later, { now, secret }), null);
  assert.equal(
    checkLink(new URL("https://sign.example.com/api/v1/uploads/u1"), {
      now,
      secret,
    }),
    null,
  );
});
