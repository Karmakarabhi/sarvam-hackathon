import assert from "node:assert/strict";
import { test } from "node:test";
import { audioResponse } from "../lib/range.ts";

const bytes = Uint8Array.from({ length: 10 }, (_, i) => i);
const ask = async (range: string | null) => {
  const response = audioResponse(bytes, "audio/mpeg", range);
  return [response.status, response.headers.get("content-range"), [...new Uint8Array(await response.arrayBuffer())]];
};

test("audio can be sent whole or in the part a phone asks for", async () => {
  assert.deepEqual(await ask(null), [200, null, [...bytes]]);
  assert.deepEqual(await ask("bytes=0-1"), [206, "bytes 0-1/10", [0, 1]]);
  assert.deepEqual(await ask("bytes=7-"), [206, "bytes 7-9/10", [7, 8, 9]]);
  assert.deepEqual(await ask("bytes=-2"), [206, "bytes 8-9/10", [8, 9]]);
  assert.deepEqual(await ask("bytes=5-999"), [206, "bytes 5-9/10", [5, 6, 7, 8, 9]]);
  assert.deepEqual(await ask("bytes=10-"), [416, "bytes */10", []]);
  assert.deepEqual(await ask("items=1-2"), [200, null, [...bytes]]);
});
