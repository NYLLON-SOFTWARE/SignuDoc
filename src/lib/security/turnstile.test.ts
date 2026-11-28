import assert from "node:assert/strict";
import { test } from "node:test";

import { rejectBots } from "./bot-protection.ts";
import { checkTurnstile, TURNSTILE_TOKEN_HEADER } from "./turnstile.ts";

const env = { TURNSTILE_SECRET_KEY: "secret-key" };

function request(headers: Record<string, string> = {}) {
  return new Request("https://sign.example.com/api/auth/sign-in/email", {
    headers,
    method: "POST",
  });
}

/** A Siteverify that records what it was sent and answers with `result`. */
function siteverify(result: unknown, status = 200) {
  const calls: URLSearchParams[] = [];
  const fetchImpl = (async (
    _url: string | URL | Request,
    init?: RequestInit,
  ) => {
    calls.push(init?.body as URLSearchParams);

    return new Response(JSON.stringify(result), { status });
  }) as typeof fetch;

  return { calls, fetchImpl };
}

test("a token Turnstile accepts lets the request in, sent with the secret and the visitor's address", async () => {
  const { calls, fetchImpl } = siteverify({ success: true });
  const verdict = await checkTurnstile(
    request({
      [TURNSTILE_TOKEN_HEADER]: "token-1",
      "x-forwarded-for": "203.0.113.9",
    }),
    { env, fetchImpl },
  );

  assert.deepEqual(verdict, { isBot: false });
  assert.equal(calls[0]?.get("secret"), "secret-key");
  assert.equal(calls[0]?.get("response"), "token-1");
  assert.equal(calls[0]?.get("remoteip"), "203.0.113.9");
});

test("no token, an overlong one, or one Turnstile refuses is a bot", async () => {
  const { calls, fetchImpl } = siteverify({
    "error-codes": ["timeout-or-duplicate"],
    success: false,
  });

  assert.deepEqual(await checkTurnstile(request(), { env, fetchImpl }), {
    isBot: true,
  });
  assert.deepEqual(
    await checkTurnstile(
      request({ [TURNSTILE_TOKEN_HEADER]: "x".repeat(2049) }),
      { env, fetchImpl },
    ),
    { isBot: true },
  );
  // Neither of those needed to ask Turnstile.
  assert.equal(calls.length, 0);
  assert.deepEqual(
    await checkTurnstile(request({ [TURNSTILE_TOKEN_HEADER]: "spent" }), {
      env,
      fetchImpl,
    }),
    { isBot: true },
  );
});

test("a check that cannot be made throws, so rejectBots lets the request in", async () => {
  const withToken = request({ [TURNSTILE_TOKEN_HEADER]: "token-1" });

  // No secret on the server.
  await assert.rejects(
    checkTurnstile(withToken, { env: {}, fetchImpl: siteverify({}).fetchImpl }),
    /TURNSTILE_SECRET_KEY/,
  );
  // Turnstile itself failing, or a wrong secret.
  await assert.rejects(
    checkTurnstile(withToken, {
      env,
      fetchImpl: siteverify({ "error-codes": ["internal-error"] }).fetchImpl,
    }),
    /internal-error/,
  );
  await assert.rejects(
    checkTurnstile(withToken, {
      env,
      fetchImpl: siteverify({ "error-codes": ["invalid-input-secret"] })
        .fetchImpl,
    }),
    /invalid-input-secret/,
  );
  await assert.rejects(
    checkTurnstile(withToken, {
      env,
      fetchImpl: siteverify({}, 503).fetchImpl,
    }),
    /503/,
  );

  assert.equal(
    await rejectBots(withToken, {
      check: () =>
        checkTurnstile(withToken, {
          env: {},
          fetchImpl: siteverify({}).fetchImpl,
        }),
      enabled: true,
    }),
    null,
  );
});

test("rejectBots refuses a request without a Turnstile token with the message the forms show", async () => {
  const response = await rejectBots(request(), {
    check: (incoming) =>
      checkTurnstile(incoming, {
        env,
        fetchImpl: siteverify({ success: true }).fetchImpl,
      }),
    enabled: true,
  });

  assert.equal(response?.status, 403);
  assert.equal(
    ((await response!.json()) as { code: string }).code,
    "BOT_DETECTED",
  );
});
