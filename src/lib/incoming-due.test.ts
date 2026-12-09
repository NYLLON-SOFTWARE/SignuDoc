import assert from "node:assert/strict";
import { test } from "node:test";

import { describeDueSoon } from "./incoming-due.ts";

const DAY = 24 * 60 * 60;
// Noon UTC on some day.
const noon = 20_000 * DAY + 12 * 60 * 60;

test("no deadline, a passed one, or a far one has no badge", () => {
  assert.equal(describeDueSoon(null, noon), null);
  assert.equal(describeDueSoon(noon, noon), null);
  assert.equal(describeDueSoon(noon - 1, noon), null);
  assert.equal(describeDueSoon(noon + 4 * DAY, noon), null);
});

test("later the same day is due today, the next day tomorrow", () => {
  assert.deepEqual(describeDueSoon(noon + 60, noon), {
    label: "Due today",
    urgent: true,
  });
  assert.deepEqual(describeDueSoon(noon + DAY, noon), {
    label: "Due tomorrow",
    urgent: true,
  });
});

test("two or three days away says how many, and is not urgent", () => {
  assert.deepEqual(describeDueSoon(noon + 2 * DAY, noon), {
    label: "Due in 2 days",
    urgent: false,
  });
  assert.deepEqual(describeDueSoon(noon + 3 * DAY, noon), {
    label: "Due in 3 days",
    urgent: false,
  });
});
