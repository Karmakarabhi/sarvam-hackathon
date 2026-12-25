import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeWav, splitAtPauses } from "../lib/split.ts";

const RATE = 1000;
const tone = (seconds: number) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) => (i % 2 ? 0.5 : -0.5));
const total = (chunks: Float32Array[]) => chunks.reduce((sum, chunk) => sum + chunk.length, 0);

test("short audio stays in one piece", () => {
  assert.equal(splitAtPauses(tone(20), RATE).length, 1);
});

test("empty audio gives no pieces", () => {
  assert.equal(splitAtPauses(new Float32Array(0), RATE).length, 0);
});

test("long audio is split under the limit without losing samples", () => {
  const audio = tone(100);
  const chunks = splitAtPauses(audio, RATE);
  assert.ok(chunks.every((chunk) => chunk.length <= 28 * RATE));
  assert.equal(total(chunks), audio.length);
});

test("the cut lands inside a pause", () => {
  const audio = tone(40);
  audio.fill(0, 24 * RATE, 25 * RATE);
  const [first] = splitAtPauses(audio, RATE);
  assert.ok(first.length >= 24 * RATE && first.length <= 25 * RATE);
});

test("WAV output has a correct header and size", async () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 16_000);
  const view = new DataView(await wav.arrayBuffer());
  assert.equal(wav.size, 44 + 8);
  assert.equal(view.getUint32(24, true), 16_000);
  assert.equal(view.getInt16(46, true), 32767);
  assert.equal(view.getInt16(48, true), -32768);
  assert.equal(view.getInt16(50, true), 32767);
});
