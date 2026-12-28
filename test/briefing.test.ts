import type { SavedMemory } from "../lib/memory.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_BRIEFING_CHARS,
  buildBriefingMessages,
  isBriefingStale,
  parseBriefing,
  stripBriefingTags,
  validateBriefingText,
  tooEarlyToAsk,
} from "../lib/briefing.ts";

const memory = {
  transcript:
    "Maa's blood test was this morning. Dr. Sen said the report will come tomorrow. She started a new medicine for blood pressure.",
  language: "en-IN" as const,
  events: [
    {
      id: "e1",
      sessionId: "s1",
      type: "blood test",
      date: "2026-12-26",
      dateText: "this morning",
      personId: null,
      person: "Maa",
      quote: "Maa's blood test was this morning",
      createdAt: "2026-12-26T10:00:00.000Z",
    },
  ],
  followUps: [
    {
      id: "f1",
      sessionId: "s1",
      question: "How did the blood test go?",
      status: "open" as const,
      personId: null,
      person: "Maa",
      quote: "Ask how it went",
      createdAt: "2026-12-26T10:00:00.000Z",
    },
  ],
  briefings: [],
};

test("buildBriefingMessages includes the saved memory, target language and prompt rules", () => {
  const [system, user] = buildBriefingMessages({
    memory,
    briefingLanguage: "bn-IN",
    today: "2026-12-27",
  });

  assert.equal(system.role, "system");
  assert.match(system.content, /Use ONLY facts stated in the saved memory/);
  assert.match(system.content, /Never give medical advice/);
  assert.match(system.content, /500 characters/);
  assert.match(system.content, /"tone"/);
  assert.match(system.content, /"happy" only when the saved memory clearly has good news/);
  assert.match(system.content, /voice tags\/markup/);
  assert.match(system.content, /Bengali/);

  assert.equal(user.role, "user");
  assert.match(user.content, /Today in India: 2026-12-27/);
  assert.match(user.content, /Briefing language: Bengali/);
  assert.match(user.content, /Maa's blood test was this morning/);
  assert.match(user.content, /blood test \| when: this morning \| date: 2026-12-26 \(Saturday, 26 December 2026\) \| status: already happened[^|]* \| person: Maa/);
  assert.match(user.content, /How did the blood test go\?/);
  assert.match(user.content, /Write the briefing in Bengali/);
});

test("buildBriefingMessages changes the target language instructions", () => {
  const [hindiSystem, hindi] = buildBriefingMessages({ memory, briefingLanguage: "hi-IN", today: "2026-12-27" });
  const [englishSystem, english] = buildBriefingMessages({
    memory,
    briefingLanguage: "en-IN",
    today: "2026-12-27",
  });
  assert.match(hindi.content, /Briefing language: Hindi/);
  assert.match(hindiSystem.content, /Devanagari/);
  assert.match(english.content, /Briefing language: Indian English/);
  assert.match(englishSystem.content, /simple Indian English/);
});

test("buildBriefingMessages carries earlier open questions without repeating current ones", () => {
  const [system, user] = buildBriefingMessages({
    memory,
    briefingLanguage: "en-IN",
    today: "2026-12-27",
    earlierFollowUps: [
      { question: "Did Maa take her sugar test?", person: "Maa" },
      { question: "How did the blood test go?", person: "Maa" },
    ],
  });
  assert.match(system.content, /carry at most one of them/);
  assert.match(user.content, /Still open from earlier recaps/);
  assert.match(user.content, /Did Maa take her sugar test\? \(about Maa\)/);
  assert.equal((user.content.match(/How did the blood test go\?/g) ?? []).length, 1);
});

test("buildBriefingMessages leaves out the carry-over block when there is nothing earlier", () => {
  const [system, user] = buildBriefingMessages({
    memory,
    briefingLanguage: "bn-IN",
    today: "2026-12-27",
    earlierFollowUps: [],
  });
  assert.doesNotMatch(system.content, /carry at most one/);
  assert.doesNotMatch(user.content, /Still open from earlier recaps/);
});

test("validateBriefingText accepts each target language and mixed English names", () => {
  const bengali = "<happy>সুসংবাদ! ডাক্তার সেন বলেছেন রিপোর্ট ভালো। জিজ্ঞেস করুন, ওষুধটা শুরু করেছেন কি?";
  assert.equal(validateBriefingText(bengali, "bn-IN"), bengali);
  assert.equal(
    validateBriefingText("<happy>সুসংবাদ! [LAUGH] রিপোর্ট ভালো।", "bn-IN"),
    "<happy>সুসংবাদ! রিপোর্ট ভালো।",
  );

  const hindi = "डॉक्टर सेन ने कहा रिपोर्ट कल आएगी। पूछिए, जाँच कैसी रही?";
  assert.equal(validateBriefingText(hindi, "hi-IN"), hindi);

  const english = "Good news! Doctor Sen said the report is normal. Ask how the test went.";
  assert.equal(validateBriefingText(english, "en-IN"), english);
});

test("validateBriefingText removes unknown markup and tags", () => {
  const messy = "<happy>সুসংবাদ! </happy><script>alert(1)</script> <excited>মা ভালো আছেন। [YAWN] জিজ্ঞেস করুন।";
  assert.equal(validateBriefingText(messy, "bn-IN"), "<happy>সুসংবাদ! alert(1) মা ভালো আছেন। জিজ্ঞেস করুন।");
  assert.equal(validateBriefingText("<lust>মা ভালো আছেন।", "bn-IN"), "মা ভালো আছেন।");
});

test("validateBriefingText rejects empty, wordless and wrong-script text", () => {
  assert.throws(() => validateBriefingText("   \n  ", "bn-IN"), /empty/);
  assert.throws(() => validateBriefingText("<happy>", "bn-IN"), /no words/);
  assert.throws(() => validateBriefingText("12345", "en-IN"), /no words/);
  assert.throws(() => validateBriefingText("Maa had a blood test this morning.", "bn-IN"), /not written in the chosen language/);
  assert.throws(() => validateBriefingText("মা আজ ভালো আছেন।", "hi-IN"), /not written in the chosen language/);
  assert.throws(() => validateBriefingText("माँ आज ठीक हैं।", "bn-IN"), /not written in the chosen language/);
});

test("validateBriefingText keeps scripts within 500 code points", () => {
  const long = "মা " + "ক ".repeat(400);
  const result = validateBriefingText(long, "bn-IN");
  assert.ok(Array.from(result).length <= MAX_BRIEFING_CHARS);
  assert.ok(result.startsWith("মা"));

  const sentences = "মা ভালো আছেন। ".repeat(80);
  const trimmed = validateBriefingText(sentences, "bn-IN");
  assert.ok(Array.from(trimmed).length <= MAX_BRIEFING_CHARS);
  assert.ok(trimmed.endsWith("।"));
});

test("stripBriefingTags removes every tag cleanly for the public fallback", () => {
  assert.equal(
    stripBriefingTags("<happy>সুসংবাদ! [LAUGH] মা ভালো আছেন। [SIGH] জিজ্ঞেস করুন।"),
    "সুসংবাদ! মা ভালো আছেন। জিজ্ঞেস করুন।",
  );
  assert.equal(stripBriefingTags("It's fine [SIGH]."), "It's fine.");
  assert.equal(stripBriefingTags("Report on 3 November."), "Report on 3 November.");
});

test("parseBriefing reads fenced JSON and adds the happy tag only for clearly good news", () => {
  const happy = '```json\n{"briefing": "<whisper>সুসংবাদ! রিপোর্ট ভালো এসেছে।", "tone": "happy"}\n```';
  assert.equal(parseBriefing(happy, "bn-IN"), "<happy>সুসংবাদ! রিপোর্ট ভালো এসেছে।");

  const neutral = '{"briefing": "মায়ের রক্ত পরীক্ষা হয়েছে। জিজ্ঞেস করুন কেমন হলো।", "tone": "neutral"}';
  assert.equal(parseBriefing(neutral, "bn-IN"), "মায়ের রক্ত পরীক্ষা হয়েছে। জিজ্ঞেস করুন কেমন হলো।");

  const unknownTone = '{"briefing": "Maa is fine.", "tone": "excited"}';
  assert.equal(parseBriefing(unknownTone, "en-IN"), "Maa is fine.");

  assert.throws(() => parseBriefing("not json", "bn-IN"), /not valid JSON/);
  assert.throws(() => parseBriefing('{"briefing": 4, "tone": "neutral"}', "bn-IN"), /no briefing text/);
  assert.throws(() => parseBriefing("[]", "bn-IN"), /not a JSON object/);
  assert.throws(
    () => parseBriefing('{"briefing": "Maa is fine.", "tone": "neutral"}', "bn-IN"),
    /not written in the chosen language/,
  );
});

test("isBriefingStale refreshes a briefing once its words are out of date", () => {
  const createdAt = "2026-12-28T06:00:00.000Z";
  const event = [{ date: "2026-12-29" }];
  const plain = { text: "Her blood test is on Tuesday.", createdAt };
  assert.equal(isBriefingStale({ text: "Her test is today.", createdAt }, [], "2026-12-28"), false);
  assert.equal(isBriefingStale({ text: "Her test is today.", createdAt }, [], "2026-12-29"), true);
  assert.equal(isBriefingStale(plain, event, "2026-12-29"), false);
  assert.equal(isBriefingStale(plain, event, "2026-12-30"), true);
  // Rewritten after the event, it stays fresh and is not made again every day.
  assert.equal(isBriefingStale({ ...plain, createdAt: "2026-12-30T06:00:00.000Z" }, event, "2027-01-04"), false);
  // "Tuesday" could be another Tuesday after most of a week.
  assert.equal(isBriefingStale(plain, [], "2027-01-02"), false);
  assert.equal(isBriefingStale(plain, [], "2027-01-03"), true);
});

test("buildBriefingMessages asks for real days instead of today or yesterday", () => {
  const [system, user] = buildBriefingMessages({ memory, briefingLanguage: "en-IN", today: "2026-12-28" });
  assert.match(system.content, /never use words such as today/);
  assert.match(system.content, /on Monday, 28 December"/);
  assert.match(user.content, /Saturday, 26 December 2026/);
});

test("buildBriefingMessages says when the recap was recorded", () => {
  const [, user] = buildBriefingMessages({
    memory: { ...memory, createdAt: "2026-12-26T10:00:00.000Z" },
    briefingLanguage: "en-IN",
    today: "2026-12-29",
  });
  assert.match(user.content, /Recap recorded on: Saturday, 26 December 2026/);
});

test("the prompt has no example names that could leak into a briefing", () => {
  for (const briefingLanguage of ["bn-IN", "hi-IN", "en-IN"] as const) {
    const [system] = buildBriefingMessages({
      memory: { transcript: "Maa is well.", language: "en-IN", events: [], followUps: [] },
      briefingLanguage,
      today: "2026-12-28",
    });
    assert.doesNotMatch(system.content, /Sen\b|সেন|सेन/);
  }
});

test("validateBriefingText rejects words from another Indian script", () => {
  assert.throws(() => validateBriefingText("माँ doctor के पास গিয়েছিলেন।", "hi-IN"), /another script/);
  assert.throws(() => validateBriefingText("মা डॉक्टर-এর কাছে গিয়েছিলেন।", "bn-IN"), /another script/);
  assert.equal(validateBriefingText("মা doctor-এর কাছে গিয়েছিলেন।", "bn-IN"), "মা doctor-এর কাছে গিয়েছিলেন।");
});

test("a question about a coming event waits until its day", () => {
  const event = { type: "blood test", date: "2026-12-30", quote: "blood test on Wednesday" } as SavedMemory["events"][number];
  const about = (question: string) => ({ question, quote: "her knee is better, blood test on Wednesday" });
  assert.equal(tooEarlyToAsk(about("How did the blood test go?"), [event], "2026-12-29"), true);
  assert.equal(tooEarlyToAsk(about("How did the blood test go?"), [event], "2026-12-30"), false);
  assert.equal(tooEarlyToAsk(about("How is her knee?"), [event], "2026-12-29"), false);
});
