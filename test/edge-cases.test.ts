import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBriefingMessages, tooEarlyToAsk } from "../lib/briefing.ts";
import { checkCity } from "../lib/city.ts";
import type { SavedMemory } from "../lib/memory.ts";
import { readSlipFields } from "../lib/slip.ts";
import { openStore } from "../lib/store.ts";
import { buildTalkMessages, worthAsking } from "../lib/talk.ts";

const TODAY = "2026-12-28";

function recap(
  id: string,
  transcript: string,
  events: Array<{ type: string; date: string | null; dateText?: string; quote: string }> = [],
  questions: Array<{ question: string; quote: string; status?: "open" | "done" }> = [],
  day = TODAY,
): SavedMemory {
  const shared = { sessionId: id, personId: null, person: null, createdAt: `${day}T04:00:00Z` };
  return {
    id,
    transcript,
    language: "en-IN",
    createdAt: shared.createdAt,
    briefings: [],
    events: events.map((event, index) => ({ id: `${id}-e${index}`, dateText: null, ...shared, ...event })),
    followUps: questions.map((item, index) => ({ id: `${id}-q${index}`, status: "open" as const, ...shared, ...item })),
  };
}

const talkPrompt = (memories: SavedMemory[]) =>
  buildTalkMessages({ question: "What should I ask?", turns: [], memories, people: [], language: "en-IN", today: TODAY })[0].content;

test("an operation with no exact day is not asked about as if it were over", () => {
  const quote = "cataract operation is next month";
  const memory = recap("a", `Maa's ${quote}`, [{ type: "cataract operation", date: null, dateText: "next month", quote }], [
    { question: "How did the cataract operation go?", quote },
  ]);
  assert.deepEqual(worthAsking([memory], TODAY), { now: [], soon: ["cataract operation, but the day is not known"] });
  assert.match(talkPrompt([memory]), /suggest asking which day it is, never how it went/);
});

test("on the day itself, an event is mentioned once and not as finished", () => {
  const quote = "blood test is this evening";
  const memory = recap("a", `Maa's ${quote}`, [{ type: "blood test", date: TODAY, quote }], [
    { question: "How did the blood test go?", quote },
  ]);
  assert.deepEqual(worthAsking([memory], TODAY).now, []);
  assert.match(talkPrompt([memory]), /- Today: blood test on .*It may or may not be over/);
});

test("something planned long ago still comes up when it happens, and after", () => {
  const quote = "operation is on 29 December";
  const old = recap("a", `Maa's ${quote}`, [{ type: "operation", date: "2026-12-29", quote }], [
    { question: "How did the operation go?", quote },
  ], "2026-11-01");
  assert.equal(worthAsking([old], TODAY).soon.length, 1);
  assert.deepEqual(worthAsking([old], "2026-12-30").now, ["How did the operation go?"]);
  assert.deepEqual(worthAsking([old], "2027-02-01").now, []);
  const newer = Array.from({ length: 12 }, (_, index) => recap(`n${index}`, "We talked about lunch."));
  assert.match(talkPrompt([...newer, old]), /operation is on 29 December/);
});

test("the end of a long recap still reaches the answer", () => {
  const long = `${"We talked about the garden. ".repeat(40)}She fell in the bathroom.`;
  assert.match(talkPrompt([recap("a", long)]), /She fell in the bathroom/);
  const newer = Array.from({ length: 4 }, (_, index) => recap(`n${index}`, "We talked about lunch."));
  const older = recap("a", long, [], [{ question: "Is she hurt?", quote: "She fell in the bathroom" }]);
  assert.match(talkPrompt([...newer, older]), /cut short[\s\S]*Also said: "She fell in the bathroom"/);
});

test("a later test does not hide a question about an earlier one", () => {
  const next = recap("b", "", [{ type: "blood test", date: "2027-01-10", quote: "next blood test is on 10 January" }]);
  const past = recap("a", "", [{ type: "blood test", date: "2026-12-20", quote: "blood test was on Sunday" }], [
    { question: "Was the blood test report normal?", quote: "report is awaited" },
    { question: "How did the blood test go?", quote: "blood test was on Sunday" },
  ]);
  const events = [...next.events, ...past.events];
  assert.deepEqual(past.followUps.map((item) => tooEarlyToAsk(item, events, TODAY)), [false, false]);
});

test("a briefing leaves out answered questions, and is careful after a death or a danger sign", () => {
  const prompt = (memory: SavedMemory) =>
    buildBriefingMessages({ memory, briefingLanguage: "en-IN", today: TODAY }).map((item) => item.content).join("\n");
  const answered = recap("a", "Report awaited", [], [{ question: "Did it come?", quote: "Report awaited", status: "done" }]);
  assert.doesNotMatch(prompt(answered), /Did it come\?/);
  assert.match(prompt(recap("a", "Grandma passed away last night")), /sorry for their loss/);
  assert.match(prompt(recap("a", "Maa has chest pain")), /call home about it straight away/);
  assert.doesNotMatch(prompt(recap("a", "Maa cooked fish")), /sorry for their loss|straight away/);
});

test("editing keeps answered questions answered, and answering clears the old briefing", () => {
  const store = openStore(":memory:");
  try {
    const followUps = [
      { question: "How is her knee?", person: null, quote: "her knee hurts" },
      { question: "Did she see a doctor?", person: null, quote: "her knee hurts" },
    ];
    const base = { transcript: "her knee hurts", language: "en-IN" as const, events: [] };
    const memory = store.saveMemory({ id: "11111111-1111-4111-8111-111111111111", ...base, people: [], followUps });
    assert.equal(memory.id, "11111111-1111-4111-8111-111111111111");
    store.saveBriefingScript(memory.id, { language: "en-IN", text: "Ask about her knee." });
    store.setFollowUpStatus(memory.followUps[1].id, "done");
    assert.deepEqual(store.getMemory(memory.id)?.briefings, []);

    const edited = store.updateMemory(memory.id, {
      ...base,
      followUps: [{ ...followUps[0], question: "Is her knee better?" }, followUps[1]],
    });
    assert.deepEqual(edited?.followUps.map(({ id, status }) => [id, status]), [
      [memory.followUps[0].id, "open"],
      [memory.followUps[1].id, "done"],
    ]);
  } finally {
    store.close();
  }
});

test("a failed weather check is not reported as a quiet day", async () => {
  const down = async () => {
    throw new Error("down");
  };
  const place = { name: "Kolkata", region: "West Bengal", lat: 22.57, lon: 88.36 };
  assert.deepEqual(await checkCity(place, { fetchImpl: down as typeof fetch }), { notes: [], complete: false });
});

test("a paper with an unclear date gets no question about how it went", () => {
  const slip = readSlipFields(
    { result: { what: "Blood test", date: "2027-01-05" }, annotations: { date: { confidence: 0.4 } } },
    "en-IN",
  );
  assert.equal(slip?.draft.events[0].date, null);
  assert.deepEqual(slip?.draft.followUps, []);
});

test("the old day of a cancelled plan never reaches the answer", () => {
  const quote = "blood test is on Wednesday";
  const old = recap("a", `Maa's ${quote}. She cooked fish.`, [{ type: "blood test", date: "2026-12-30", quote }], [], "2026-12-27");
  const cancelled = "blood test got cancelled";
  const newer = recap("b", `The ${cancelled}.`, [{ type: "blood test (cancelled)", date: null, quote: cancelled }]);
  const prompt = talkPrompt([newer, old]);
  assert.doesNotMatch(prompt, /Wednesday|30 December/);
  assert.match(prompt, /She cooked fish/);

  const both = "blood test is on Wednesday and Riya's wedding is on 14 February";
  const shared = recap("a", `Maa's ${both}.`, [
    { type: "blood test", date: "2026-12-30", quote: both },
    { type: "wedding", date: "2027-02-14", quote: both },
  ], [], "2026-12-27");
  assert.doesNotMatch(talkPrompt([newer, shared]), /Wednesday|30 December/);
  assert.match(talkPrompt([newer, shared]), /wedding.*14 February 2027/);
});
