import assert from "node:assert/strict";
import { test } from "node:test";

import {
  handleIncomingLinkRequest,
  INCOMING_LINK_LIMIT_PER_SIGNER,
  INCOMING_LINK_LIMIT_PER_USER,
  type IncomingLinkDependencies,
} from "./incoming-link-handler.ts";
import { IncomingSigningError } from "./incoming-signing.ts";

// The route's request handling with its session, rate limit and link
// minting replaced, so it runs without a database. The session check is
// requireVerifiedSenderSession's own (401, 403): here only that its refusal
// is passed on untouched and stops everything after it.

const SESSION = {
  user: {
    email: "alex@example.test",
    emailVerified: true,
    id: "user-1",
  },
};

type Calls = {
  issued: Parameters<IncomingLinkDependencies["issueLink"]>[0][];
  limited: { key: string; limit: number }[];
};

function setup(overrides: Partial<IncomingLinkDependencies> = {}) {
  const calls: Calls = { issued: [], limited: [] };
  const dependencies: IncomingLinkDependencies = {
    applyRateLimit: (input) => {
      calls.limited.push({ key: input.key, limit: input.limit });

      return Promise.resolve(null);
    },
    issueLink: (input) => {
      calls.issued.push(input);

      return Promise.resolve({ path: "/sign/abc123" });
    },
    requireSession: () => Promise.resolve(SESSION as never),
    ...overrides,
  };

  return { calls, dependencies };
}

function post() {
  return new Request("https://sign.example.test/api/incoming/s1/link", {
    headers: {
      "user-agent": "test-agent",
      "x-forwarded-for": "203.0.113.9",
    },
    method: "POST",
  });
}

test("a request with no session gets the 401 and nothing else runs", async () => {
  const { calls, dependencies } = setup({
    requireSession: () =>
      Promise.resolve(
        Response.json({ error: "Unauthorized." }, { status: 401 }),
      ),
  });
  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 401);
  assert.deepEqual(calls.limited, []);
  assert.deepEqual(calls.issued, []);
});

test("an unverified email gets the 403 and nothing else runs", async () => {
  const { calls, dependencies } = setup({
    requireSession: () =>
      Promise.resolve(
        Response.json(
          { error: "Verify your email address before continuing." },
          { status: 403 },
        ),
      ),
  });
  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 403);
  assert.deepEqual(calls.limited, []);
  assert.deepEqual(calls.issued, []);
});

test("over the per-person limit gets a 429 and no link is made", async () => {
  const { calls, dependencies } = setup({
    applyRateLimit: (input) => {
      calls.limited.push({ key: input.key, limit: input.limit });

      return Promise.resolve(
        Response.json(
          { error: input.message },
          { headers: { "retry-after": "60" }, status: 429 },
        ),
      );
    },
  });
  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(calls.limited.length, 1);
  assert.deepEqual(calls.issued, []);
});

test("over the limit for one document gets a 429 after the person's own", async () => {
  const { calls, dependencies } = setup();
  let seen = 0;

  dependencies.applyRateLimit = (input) => {
    calls.limited.push({ key: input.key, limit: input.limit });
    seen += 1;

    return Promise.resolve(
      seen === 2 ? Response.json({}, { status: 429 }) : null,
    );
  };

  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 429);
  assert.deepEqual(calls.limited, [
    { key: "incoming-link:user-1", limit: INCOMING_LINK_LIMIT_PER_USER },
    {
      key: "incoming-link:user-1:s1",
      limit: INCOMING_LINK_LIMIT_PER_SIGNER,
    },
  ]);
  assert.deepEqual(calls.issued, []);
});

test("a verified person gets the path of the signing page, and nothing else", async () => {
  const { calls, dependencies } = setup();
  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { path: "/sign/abc123" });
  assert.deepEqual(calls.issued, [
    {
      ipAddress: "203.0.113.9",
      signerId: "s1",
      userAgent: "test-agent",
      viewer: {
        email: "alex@example.test",
        emailVerified: true,
        userId: "user-1",
      },
    },
  ]);
});

test("the address comes from the session, never from the request", async () => {
  const { calls, dependencies } = setup();
  const request = new Request(
    "https://sign.example.test/api/incoming/s1/link?email=bea@example.test",
    {
      body: JSON.stringify({ email: "bea@example.test" }),
      method: "POST",
    },
  );

  await handleIncomingLinkRequest(request, "s1", dependencies);

  assert.equal(calls.issued[0]!.viewer.email, "alex@example.test");
});

test("a refusal from the lib is passed on with its status and no store", async () => {
  const { dependencies } = setup({
    issueLink: () =>
      Promise.reject(new IncomingSigningError("Document not found.", 404)),
  });
  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error: "Document not found." });
});

test("an unexpected failure is a plain 500 that says nothing of the cause", async (t) => {
  t.mock.method(console, "error", () => undefined);

  const { dependencies } = setup({
    issueLink: () => Promise.reject(new Error("connection to db-7 refused")),
  });
  const response = await handleIncomingLinkRequest(post(), "s1", dependencies);

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    error: "Unable to open this document.",
  });
});
