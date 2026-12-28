import assert from "node:assert/strict";
import { test } from "node:test";
import { isVisitorId, newVisitorId, snapshotPath, VISITOR_COOKIE_OPTIONS } from "../lib/visitor.ts";

test("every visitor gets a different valid id and file", () => {
  const ids = Array.from({ length: 50 }, newVisitorId);
  assert.ok(ids.every(isVisitorId));
  assert.equal(new Set(ids.map(snapshotPath)).size, 50);
});

test("the file name is stable and does not reveal the id", () => {
  const id = newVisitorId();
  assert.equal(snapshotPath(id), snapshotPath(id));
  assert.ok(!snapshotPath(id).includes(id));
});

test("made-up or unsafe ids are rejected", () => {
  for (const bad of [undefined, null, "", "abc", "../call-maa", "A".repeat(64), `${"a".repeat(64)}\n`, "a".repeat(65)]) {
    assert.equal(isVisitorId(bad), false);
    assert.throws(() => snapshotPath(bad as string));
  }
});

test("the cookie is hidden from scripts and sent only over HTTPS", () => {
  assert.equal(VISITOR_COOKIE_OPTIONS.httpOnly, true);
  assert.equal(VISITOR_COOKIE_OPTIONS.secure, true);
});
