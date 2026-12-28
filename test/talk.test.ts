import assert from "node:assert/strict";
import { test } from "node:test";
import type { SavedMemory } from "../lib/memory.ts";
import { buildTalkMessages, cleanTurns, parseTalk, worthAsking } from "../lib/talk.ts";
import { createListener } from "../lib/voice-activity.ts";

const memory = {
  id: "m1",
  transcript: "Maa's blood test is on Tuesday.",
  language: "en-IN",
  createdAt: "2026-12-28T06:00:00.000Z",
  briefings: [],
  events: [{ id: "e1", type: "blood test", date: "2026-12-29", dateText: "Tuesday", person: "Maa", quote: "blood test is on Tuesday" }],
  followUps: [
    { id: "f1", question: "How did the blood test go?", status: "open" },
    { id: "f2", question: "Old answered question?", status: "done" },
  ],
} as unknown as SavedMemory;

const build = (memories: SavedMemory[], turns = [{ question: "Hi", answer: "Hello" }]) =>
  buildTalkMessages({ question: "What should I ask?", turns, memories, people: [], language: "en-IN", today: "2026-12-30" });

test("the voice answer is given only saved memories, with what has already happened", () => {
  const messages = build([memory]);
  assert.match(messages[0].content, /blood test \| .*status: already happened/);
  assert.match(messages[0].content, /How did the blood test go\?/);
  assert.doesNotMatch(messages[0].content, /Old answered question/);
  assert.deepEqual(messages.map((message) => message.role), ["system", "user", "assistant", "user"]);
  assert.match(build([], [])[0].content, /Nothing saved yet/);
});

test("a test still to come is never asked about as if it were over", () => {
  assert.deepEqual(worthAsking([memory], "2026-12-28"), { now: [], soon: ["blood test on Tuesday, 29 December 2026"] });
  assert.deepEqual(worthAsking([memory], "2026-12-30"), { now: ["How did the blood test go?"], soon: [] });
  assert.deepEqual(worthAsking([memory], "2027-02-01"), { now: [], soon: [] });
});

test("with nothing important, it offers an easy chat", () => {
  const calm = { ...memory, events: [], followUps: [] };
  assert.match(build([calm])[0].content, /Nothing important is waiting/);
  assert.doesNotMatch(build([memory])[0].content, /Nothing important is waiting/);
});

test("a serious thing in her city comes first, a mild one last", () => {
  const note = (serious: boolean, fact: string) => ({ kind: "weather" as const, serious, date: "2026-12-30", fact });
  const ask = (city: ReturnType<typeof note>[], memories: SavedMemory[]) =>
    buildTalkMessages({ question: "?", turns: [], memories, people: [], city, language: "en-IN", today: "2026-12-30" })[0].content;
  const both = ask([note(true, "Very heavy rain"), note(false, "Dense fog")], [memory]);
  assert.ok(both.indexOf("Ask first, before anything else: Very heavy rain") < both.indexOf("Ask now:"));
  // Ordinary weather only fills a gap, so it never crowds out a real event.
  assert.doesNotMatch(both, /- From her city: Dense fog/);
  assert.match(ask([note(false, "Dense fog")], []), /start with this easy thing to bring up:\n- From her city: Dense fog/);
  assert.doesNotMatch(ask([], [memory]), /Her city today/);
});

test("earlier turns from the browser are trimmed", () => {
  const turns = cleanTurns([...Array(9)].map(() => ({ question: "q".repeat(900), answer: "a" })).concat([{ question: "", answer: "x" }]));
  assert.equal(turns.length, 5);
  assert.equal(turns[0].question.length, 400);
  assert.deepEqual(cleanTurns("nonsense"), []);
});

test("answers must be in the chosen language and free of markup", () => {
  assert.equal(parseTalk('{"answer":"Ask her <b>gently</b>."}', "en-IN"), "Ask her gently.");
  assert.equal(parseTalk('{"answer":"On Tuesday (2026-12-29)."}', "en-IN"), "On Tuesday.");
  assert.throws(() => parseTalk('{"answer":"Ask her."}', "bn-IN"));
  assert.throws(() => parseTalk('{"reply":"x"}', "en-IN"));
});

const hear = (levels: Array<[number, number]>) => {
  const listen = createListener();
  let time = 0;
  for (const [level, length] of levels) {
    for (const end = time + length; time < end; ) {
      time += 60;
      const result = listen(level, time);
      if (result === "finished" || result === "nothing") return { result, time };
    }
  }
  return { result: "still listening", time };
};

test("listening stops by itself after the question", () => {
  const { result, time } = hear([[0.003, 900], [0.12, 1500], [0.003, 600], [0.1, 900], [0.003, 5000]]);
  assert.equal(result, "finished");
  assert.ok(time > 5200 && time < 5600, String(time));
});

test("silence and a short click are not a question", () => {
  assert.equal(hear([[0.003, 9000]]).result, "nothing");
  assert.equal(hear([[0.003, 900], [0.3, 60], [0.003, 9000]]).result, "nothing");
  assert.equal(hear([[0.03, 9000]]).result, "nothing");
});
