import assert from "node:assert/strict";
import test from "node:test";

import { formatSigningDate } from "./signing-date.ts";

// 20:38 UTC on November 21, 2026: already the 22nd in India.
const MOMENT = Date.UTC(2026, 10, 21, 20, 38, 53);
const INDIA = -330;

test("a date field stamps the signer's own day by default", () => {
  assert.equal(formatSigningDate(MOMENT, INDIA), "22 novembre 2026");
  assert.equal(formatSigningDate(MOMENT, INDIA, "date"), "22 novembre 2026");
});

test("the time is the signer's own, with its offset from UTC", () => {
  assert.equal(formatSigningDate(MOMENT, INDIA, "time"), "02:08 (UTC+05:30)");
  assert.equal(
    formatSigningDate(MOMENT, INDIA, "date_time"),
    "22 novembre 2026, 02:08 (UTC+05:30)",
  );
  assert.equal(formatSigningDate(MOMENT, 300, "time"), "15:38 (UTC-05:00)");
  assert.equal(formatSigningDate(MOMENT, 0, "time"), "20:38 (UTC)");
});

test("midnight and noon read as 00:xx and 12:xx on a 24-hour clock", () => {
  assert.equal(
    formatSigningDate(Date.UTC(2026, 0, 1, 0, 5), 0, "time"),
    "00:05 (UTC)",
  );
  assert.equal(
    formatSigningDate(Date.UTC(2026, 0, 1, 12, 0), 0, "time"),
    "12:00 (UTC)",
  );
});
