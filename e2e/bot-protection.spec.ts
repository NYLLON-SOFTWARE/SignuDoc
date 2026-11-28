import { expect, test } from "@playwright/test";

import { e2eTurnstilePort } from "../playwright.config";

// Runs with E2E_TURNSTILE=1 only (see playwright.config.ts). The rest of the
// test then signs up, signs in, sets up and uses the contact form with the
// check on, which shows the browser sends a token the server accepts.

test.skip(
  process.env.E2E_TURNSTILE !== "1",
  "Turnstile is only on with E2E_TURNSTILE=1",
);

const stats = async () =>
  (await (
    await fetch(`http://127.0.0.1:${String(e2eTurnstilePort)}/stats`)
  ).json()) as { accepted: number; refused: number };

test("a protected request without a Turnstile token, or with a made-up one, is refused", async ({
  request,
}) => {
  const attempts: Record<string, string>[] = [
    {},
    { "x-turnstile-token": "made-up" },
  ];

  for (const headers of attempts) {
    const response = await request.post("/api/auth/sign-in/email", {
      data: { email: "nobody@example.com", password: "wrong password" },
      headers,
    });

    expect(response.status()).toBe(403);
    expect(((await response.json()) as { code: string }).code).toBe(
      "BOT_DETECTED",
    );
  }
});

test("the browser gets a token for a protected request and the server accepts it", async ({
  page,
}) => {
  const before = await stats();

  await page.goto("/verify");

  const status = await page.evaluate(async () => {
    const response = await fetch("/api/auth/sign-in/email", {
      body: JSON.stringify({
        email: "nobody@example.com",
        password: "wrong password",
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
    };

    return { code: body.code ?? null, status: response.status };
  });

  // Past the bot check: refused for the password, not as a bot.
  expect(status.code).not.toBe("BOT_DETECTED");
  expect((await stats()).accepted).toBe(before.accepted + 1);

  // A request the check does not cover gets no token.
  await page.evaluate(() => fetch("/api/auth/get-session"));
  expect((await stats()).accepted).toBe(before.accepted + 1);
});
