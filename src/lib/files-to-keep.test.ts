import assert from "node:assert/strict";
import { test } from "node:test";

import { describeFilesToKeep, keepPronoun } from "./files-to-keep.ts";

test("a completed envelope has a signed PDF and a certificate to keep", () => {
  assert.equal(
    describeFilesToKeep("completed"),
    "il PDF firmato e il certificato",
  );
  assert.equal(keepPronoun("completed"), "conservarli");
});

test("a declined or voided envelope has only its certificate (issue #235)", () => {
  for (const status of ["declined", "voided"]) {
    assert.equal(describeFilesToKeep(status), "il certificato");
    assert.equal(keepPronoun(status), "conservarlo");
  }
});
