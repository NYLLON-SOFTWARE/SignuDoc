import assert from "node:assert/strict";
import test from "node:test";

import { formatLocalTime } from "./local-time.ts";

const unix = (iso: string) => Date.parse(iso) / 1000;

test("a moment is written in the reader's time zone, which is named", () => {
  const sentAt = unix("2026-11-18T23:00:23Z");

  assert.equal(
    formatLocalTime(sentAt, "shortDateTime", "America/Detroit"),
    "18 nov, 18:00 GMT-5",
  );
  assert.equal(
    formatLocalTime(sentAt, "shortDateTime", "Europe/Belgrade"),
    "19 nov, 00:00 CET",
  );
  assert.equal(
    formatLocalTime(sentAt, "shortDateTime", "UTC"),
    "18 nov, 23:00 UTC",
  );
});

test("a date is the reader's calendar day, not the day in UTC", () => {
  // Already the 19th in UTC, still the evening of the 18th in Detroit.
  const timestamp = unix("2026-12-19T02:00:00Z");

  assert.equal(
    formatLocalTime(timestamp, "date", "America/Detroit"),
    "18 dicembre 2026",
  );
  assert.equal(
    formatLocalTime(timestamp, "shortDate", "America/Detroit"),
    "18 dic 2026",
  );
  assert.equal(
    formatLocalTime(timestamp, "dateTime", "America/Detroit"),
    "18 dicembre 2026 alle ore 21:00 GMT-5",
  );
  assert.equal(formatLocalTime(timestamp, "date", "UTC"), "19 dicembre 2026");
  assert.equal(
    formatLocalTime(timestamp, "dateTime", "UTC"),
    "19 dicembre 2026 alle ore 02:00 UTC",
  );
});

test("the hour that happens twice when clocks go back is told apart", () => {
  assert.equal(
    formatLocalTime(
      unix("2026-11-01T05:30:00Z"),
      "shortDateTime",
      "America/Detroit",
    ),
    "1 nov, 01:30 GMT-4",
  );
  assert.equal(
    formatLocalTime(
      unix("2026-11-01T06:30:00Z"),
      "shortDateTime",
      "America/Detroit",
    ),
    "1 nov, 01:30 GMT-5",
  );
});
