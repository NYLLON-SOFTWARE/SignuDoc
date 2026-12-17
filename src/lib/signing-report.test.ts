import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatCompletionRate,
  formatTimeToComplete,
  interpolatedPercentile,
  parseSigningReportPeriod,
  parseSigningReportScope,
  signingReportHref,
  summarizeSigningReport,
  type SigningReportEnvelope,
} from "./signing-report.ts";

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const now = 20_000 * DAY;
const sentAt = now - 60 * DAY;

function envelope(
  status: string,
  overrides: Partial<SigningReportEnvelope> = {},
): SigningReportEnvelope {
  return {
    completedAt: null,
    expiresAt: now + 30 * DAY,
    sentAt,
    status,
    ...overrides,
  };
}

function completedAfter(days: number): SigningReportEnvelope {
  return envelope("completed", { completedAt: sentAt + days * DAY });
}

test("ten sent envelopes, worked out by hand", () => {
  const summary = summarizeSigningReport(
    [
      ...[5, 1, 30, 2, 3, 2].map(completedAfter),
      envelope("declined"),
      envelope("voided"),
      envelope("sent", { expiresAt: now - DAY }),
      envelope("sent"),
    ],
    now,
  );

  assert.deepEqual(summary, {
    completed: 6,
    completionRate: 6 / 9,
    declined: 1,
    ended: 9,
    expired: 1,
    // Between 2 and 3. The mean, 7.2 days, would say something else.
    medianSeconds: 2.5 * DAY,
    p80Seconds: 5 * DAY,
    sent: 10,
    stillOut: 1,
    timed: 6,
    voided: 1,
  });
  assert.equal(formatCompletionRate(summary.completionRate!), "66.7%");
});

test("with nothing ended there is no rate and no time, rather than zero", () => {
  for (const envelopes of [[], [envelope("sent")]]) {
    const summary = summarizeSigningReport(envelopes, now);

    assert.equal(summary.completionRate, null);
    assert.equal(summary.medianSeconds, null);
    assert.equal(summary.p80Seconds, null);
  }

  // Something ended and nothing was completed: that is a real zero.
  assert.equal(
    summarizeSigningReport([envelope("declined")], now).completionRate,
    0,
  );
});

test("an envelope expires at its deadline, and never without one", () => {
  const summary = summarizeSigningReport(
    [
      envelope("sent", { expiresAt: now - 1 }),
      envelope("sent", { expiresAt: now }),
      envelope("sent", { expiresAt: now + 1 }),
      // Sent before deadlines existed.
      envelope("sent", { expiresAt: null, sentAt: 0 }),
    ],
    now,
  );

  assert.equal(summary.expired, 2);
  assert.equal(summary.stillOut, 2);
});

test("a passed deadline does not change how an ended envelope is counted", () => {
  const passed = { expiresAt: sentAt + DAY };
  const summary = summarizeSigningReport(
    [
      // Voided after it expired, and while it was still open.
      envelope("voided", passed),
      envelope("voided"),
      envelope("declined", passed),
      // Finished after the deadline it had.
      envelope("completed", { ...passed, completedAt: sentAt + 2 * DAY }),
    ],
    now,
  );

  assert.deepEqual(
    [summary.voided, summary.declined, summary.completed, summary.expired],
    [2, 1, 1, 0],
  );
  assert.equal(summary.medianSeconds, 2 * DAY);
});

test("a missing or impossible completion time is counted but not timed", () => {
  const summary = summarizeSigningReport(
    [
      envelope("completed", { completedAt: null }),
      envelope("completed", { completedAt: sentAt - 1 }),
      // In the same second as it was sent: quick, but possible.
      envelope("completed", { completedAt: sentAt }),
      completedAfter(4),
    ],
    now,
  );

  assert.equal(summary.completed, 4);
  assert.equal(summary.completionRate, 1);
  assert.equal(summary.timed, 2);
  assert.equal(summary.medianSeconds, 2 * DAY);
});

test("percentiles interpolate between the two nearest values", () => {
  assert.equal(interpolatedPercentile([], 0.5), null);
  assert.equal(interpolatedPercentile([7], 0.8), 7);
  assert.equal(interpolatedPercentile([30, 1, 2], 0.5), 2);
  // Taking the nearest value instead would give 4.
  assert.ok(Math.abs(interpolatedPercentile([4, 1, 3, 2], 0.8)! - 3.4) < 1e-9);
  // Numbers, not text: 10 comes after 9.
  assert.equal(interpolatedPercentile([10, 9, 1], 1), 10);
});

test("times read in the unit that suits them", () => {
  assert.equal(formatTimeToComplete(0), "Under a minute");
  assert.equal(formatTimeToComplete(60), "1 minute");
  assert.equal(formatTimeToComplete(59 * 60), "59 minutes");
  assert.equal(formatTimeToComplete(HOUR - 1), "1 hour");
  assert.equal(formatTimeToComplete(3.5 * HOUR), "3.5 hours");
  assert.equal(formatTimeToComplete(DAY - 1), "1 day");
  assert.equal(formatTimeToComplete(2.5 * DAY), "2.5 days");
  assert.equal(formatTimeToComplete(5 * DAY), "5 days");
});

test("rates have at most one decimal", () => {
  assert.equal(formatCompletionRate(0), "0%");
  assert.equal(formatCompletionRate(1), "100%");
  assert.equal(formatCompletionRate(0.875), "87.5%");
});

test("the address names the scope and the period, and anything else is the default", () => {
  assert.equal(signingReportHref("mine", "90d"), "/signing-report");
  assert.equal(
    signingReportHref("team", "all"),
    "/signing-report?view=team&period=all",
  );
  assert.equal(parseSigningReportPeriod("12m"), "12m");
  assert.equal(parseSigningReportPeriod("constructor"), "90d");
  assert.equal(parseSigningReportScope("all"), "all");
  assert.equal(parseSigningReportScope(""), "mine");
});
