import assert from "node:assert/strict";
import { test } from "node:test";

import { dashboardViewsFor, incomingBadge } from "./dashboard-views.ts";

const base = {
  emailVerified: true,
  hasIncoming: false,
  isAdmin: false,
  onTeam: false,
  requestedView: "mine" as const,
};

test("nothing waiting and not asked for: no Action required tab", () => {
  assert.deepEqual(dashboardViewsFor(base), ["mine"]);
});

test("something waiting: the tab is there", () => {
  assert.deepEqual(dashboardViewsFor({ ...base, hasIncoming: true }), [
    "mine",
    "incoming",
  ]);
});

test("asked for by name with nothing waiting: a verified account keeps the view", () => {
  assert.deepEqual(dashboardViewsFor({ ...base, requestedView: "incoming" }), [
    "mine",
    "incoming",
  ]);
});

test("asked for by name by an unverified account: never offered", () => {
  assert.deepEqual(
    dashboardViewsFor({
      ...base,
      emailVerified: false,
      requestedView: "incoming",
    }),
    ["mine"],
  );
});

test("the other views keep their order and their own conditions", () => {
  assert.deepEqual(
    dashboardViewsFor({
      ...base,
      hasIncoming: true,
      isAdmin: true,
      onTeam: true,
    }),
    ["mine", "incoming", "team", "all"],
  );
  assert.deepEqual(
    dashboardViewsFor({ ...base, requestedView: "team", onTeam: true }),
    ["mine", "team"],
  );
});

test("the badge counts ready documents, and is a floor only when cut short with all ready", () => {
  const ready = { state: "ready" as const };
  const waiting = { state: "waiting" as const };

  assert.deepEqual(incomingBadge([ready, waiting], false), {
    more: false,
    ready: 1,
  });
  // Cut short, but a waiting row is shown: every ready one came first, so
  // the count is exact.
  assert.deepEqual(incomingBadge([ready, waiting], true), {
    more: false,
    ready: 1,
  });
  assert.deepEqual(incomingBadge([ready, ready], true), {
    more: true,
    ready: 2,
  });
  assert.deepEqual(incomingBadge([], false), { more: false, ready: 0 });
});
