import assert from "node:assert/strict";
import { test } from "node:test";
import { justCalled } from "../lib/after-call.ts";
import { findAnswered } from "../lib/answered.ts";
import { openStore } from "../lib/store.ts";
import { createListener } from "../lib/voice-activity.ts";

const MINUTE = 60_000;

test("the prompt appears only after a real, recent call", () => {
  const now = Date.now();
  assert.equal(justCalled(now - 5_000, now), false);
  assert.equal(justCalled(now - 10 * MINUTE, now), true);
  assert.equal(justCalled(now - 5 * 60 * MINUTE, now), false);
  assert.equal(justCalled(0, now), false);
  assert.equal(justCalled(Number("nonsense"), now), false);
});

const open = [
  { id: "a", question: "How did the blood test go?" },
  { id: "b", question: "Is her knee better?" },
];
const reply = (body: unknown, status = 200) => (async () => Response.json(body, { status })) as typeof fetch;

test("only questions that were clearly answered are closed", async () => {
  const fetchImpl = reply({ answers: { q0: { noul: 0.91 }, q1: { noul: 0.4 } } });
  assert.deepEqual(await findAnswered({ transcript: "It was normal.", open, apiKey: "k", fetchImpl }), ["a"]);
});

test("a failed check closes nothing and never blocks saving", async () => {
  const broken = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  assert.deepEqual(await findAnswered({ transcript: "x", open, apiKey: "k", fetchImpl: broken }), []);
  assert.deepEqual(await findAnswered({ transcript: "x", open, apiKey: "k", fetchImpl: reply({}, 500) }), []);
  assert.deepEqual(await findAnswered({ transcript: "x", open, apiKey: "k", fetchImpl: reply({ answers: {} }) }), []);
  assert.deepEqual(await findAnswered({ transcript: "x", open: [], apiKey: "k", fetchImpl: broken }), []);
});

test("a question can be closed and opened again", () => {
  const store = openStore(":memory:");
  const quote = "Her blood test is on Tuesday";
  const memory = store.saveMemory({
    transcript: quote,
    language: "en-IN",
    people: [],
    events: [],
    followUps: [{ question: "How did it go?", person: null, quote }],
  });
  const id = memory.followUps[0].id;
  assert.equal(store.setFollowUpStatus(id, "done"), true);
  assert.equal(store.getMemory(memory.id)?.followUps[0].status, "done");
  assert.equal(store.setFollowUpStatus(id, "open"), true);
  assert.equal(store.setFollowUpStatus("missing", "done"), false);
  store.close();
});

test("a recap allows a longer pause than a question", () => {
  const run = (pauseMs?: number) => {
    const listen = createListener({ pauseMs });
    for (let time = 60; time <= 4_000; time += 60) {
      if (listen(time < 1_500 ? 0.1 : 0.003, time) === "finished") return time;
    }
    return null;
  };
  assert.ok(run()! < 3_100);
  assert.ok(run(2_500)! > 3_900);
});
