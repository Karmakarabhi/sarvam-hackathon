import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildExtractionMessages,
  findQuote,
  isoDate,
  normalizeName,
  parseExtraction,
  todayInIndia,
  validateExtraction,
} from "../lib/memory.ts";

const transcript = [
  "Maa's blood test was this morning and Mita di went with her.",
  "Dr. Sen said the report will come tomorrow. She was nervous, so maybe ask how it went.",
  "She also started a new medicine for blood pressure yesterday.",
].join(" ");

test("findQuote returns the exact transcript words despite case, spacing and punctuation", () => {
  assert.equal(findQuote(transcript, "mita di went, with her"), "Mita di went with her");
  assert.equal(
    findQuote("মায়ের রক্ত পরীক্ষা আজ সকালে হয়েছে। মিতা দি সাথে গিয়েছিলেন।", "মিতা দি সাথে গিয়েছিলেন"),
    "মিতা দি সাথে গিয়েছিলেন",
  );
});

test("findQuote keeps Indic vowel signs in the returned quote", () => {
  const source = "মা বললেন আজ সকালে ব্লাড টেস্ট হয়েছে, মিতা দি সাথে গিয়েছিলেন।";
  assert.equal(findQuote(source, "মিতা দি সাথে গিয়েছিলেন"), "মিতা দি সাথে গিয়েছিলেন");
  assert.equal(findQuote(source, "মিতা দি"), "মিতা দি");
  assert.equal(findQuote(source, "মিতা"), "মিতা");
  assert.equal(findQuote(source, "মতা"), null);
  assert.equal(findQuote("माँ ने बताया कि मीता दीदी साथ गई थीं।", "मीता दीदी"), "मीता दीदी");
});

test("findQuote and normalizeName treat zero-width joiners as invisible", () => {
  const source = "র\u200D্যাম লিখে রাখুন। মিতা\u200Dদি এসেছেন।";
  assert.equal(findQuote(source, "র্যাম"), "র\u200D্যাম");
  assert.equal(findQuote("র্যাম লিখে রাখুন।", "র\u200D্যাম"), "র্যাম");
  assert.equal(findQuote(source, "মিতাদি"), "মিতা\u200Dদি");
  assert.equal(findQuote(source, "মিতা দি"), null);
  assert.equal(normalizeName("মিতা\u200Dদি"), normalizeName("মিতাদি"));
  assert.equal(normalizeName("মিতা\u200Cদি"), normalizeName("মিতাদি"));
});

test("findQuote rejects words that are not in the transcript", () => {
  assert.equal(findQuote(transcript, "Mita di drove her to the clinic"), null);
  assert.equal(findQuote(transcript, ""), null);
  assert.equal(findQuote(transcript, "।"), null);
  assert.equal(findQuote(transcript, "blood test tomorrow"), null);
});

test("isoDate accepts only real calendar dates", () => {
  assert.equal(isoDate("2026-12-26"), "2026-12-26");
  assert.equal(isoDate("2026-02-30"), null);
  assert.equal(isoDate("26-12-2026"), null);
  assert.equal(isoDate("2026-12-26T10:00:00Z"), null);
  assert.equal(isoDate(""), null);
  assert.equal(isoDate(null), null);
  assert.equal(isoDate("1800-01-01"), null);
  assert.equal(isoDate("2024-02-29"), "2024-02-29");
  assert.equal(isoDate("2023-02-29"), null);
  assert.equal(isoDate(" 2026-12-26 "), "2026-12-26");
});

test("normalizeName ignores case and extra spaces", () => {
  assert.equal(normalizeName("  Mita   Di "), "mita di");
  assert.equal(normalizeName("মিতা দি"), "মিতা দি");
});

test("todayInIndia uses India time, not UTC", () => {
  assert.equal(todayInIndia(new Date("2026-12-25T18:00:00Z")), "2026-12-25");
  assert.equal(todayInIndia(new Date("2026-12-25T18:31:00Z")), "2026-12-26");
});

test("buildExtractionMessages includes the transcript, language, today and known people", () => {
  const messages = buildExtractionMessages({
    transcript,
    language: "bn-IN",
    knownPeople: [{ name: "Mita di", relationship: "neighbour" }],
    today: "2026-12-26",
  });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "system");
  assert.match(messages[0].content, /Never guess/);
  assert.match(messages[1].content, /Today in India: 2026-12-26/);
  assert.match(messages[1].content, /Bengali/);
  assert.match(messages[1].content, /- Mita di \(neighbour\)/);
  assert.ok(messages[1].content.includes(transcript));

  const fresh = buildExtractionMessages({ transcript, language: "en-IN", today: "2026-12-26" });
  assert.match(fresh[1].content, /Known people: none yet\./);

  const unknownRelationship = buildExtractionMessages({
    transcript,
    language: "bn-IN",
    knownPeople: [{ name: "Mita di", relationship: null }],
    today: "2026-12-26",
  });
  assert.match(unknownRelationship[1].content, /- Mita di \(relationship not known yet\)/);
});

test("parseExtraction keeps only items backed by real transcript words", () => {
  const reply = JSON.stringify({
    people: [
      { name: "Mita di", relationship: null, quote: "Mita di went with her" },
      { name: "MITA DI", relationship: "neighbour", quote: "Mita di went with her" },
      { name: "Dr. Sen", relationship: "doctor", quote: "Dr. Sen said the report will come tomorrow" },
      { name: "Rina", relationship: null, quote: "Rina took her to hospital" },
    ],
    events: [
      {
        type: "blood test",
        date: "2026-12-26",
        dateText: "this morning",
        person: "mita di",
        quote: "Maa's blood test was this morning",
      },
      {
        type: "new medicine",
        date: "2026-02-30",
        dateText: "yesterday",
        person: "Maa",
        quote: "started a new medicine for blood pressure yesterday",
      },
      {
        type: "surgery",
        date: "2026-12-26",
        dateText: null,
        person: "Maa",
        quote: "Maa had surgery in the city hospital",
      },
    ],
    followUps: [
      { question: "How did the blood test go?", person: "Maa", quote: "maybe ask how it went" },
      { question: "How did the blood test go?", person: "Maa", quote: "maybe ask how it went" },
      { question: "When is the next scan?", person: null, quote: "she has a scan next week" },
    ],
  });

  const result = parseExtraction(reply, transcript, [{ name: "Dr. Sen", relationship: "doctor" }]);

  assert.deepEqual(
    result.people.map((person) => [person.name, person.relationship]),
    [["Mita di", null]],
  );
  assert.deepEqual(result.events, [
    {
      type: "blood test",
      date: "2026-12-26",
      dateText: "this morning",
      person: "Mita di",
      quote: "Maa's blood test was this morning",
    },
    {
      type: "new medicine",
      date: null,
      dateText: "yesterday",
      person: "Maa",
      quote: "started a new medicine for blood pressure yesterday",
    },
  ]);
  assert.deepEqual(result.followUps, [
    { question: "How did the blood test go?", person: "Maa", quote: "maybe ask how it went" },
  ]);
  // Rina, the surgery event and the scan question had no source words.
  assert.equal(result.dropped, 3);
});

test("parseExtraction strips code fences and rejects broken JSON", () => {
  const reply = '```json\n{"people":[],"events":[],"followUps":[]}\n```';
  assert.deepEqual(parseExtraction(reply, transcript), { people: [], events: [], followUps: [], dropped: 0 });
  assert.throws(() => parseExtraction("not json", transcript), /not valid JSON/);
});

test("validateExtraction reuses existing names and ignores known people", () => {
  const result = validateExtraction(
    {
      people: [{ name: "mita DI", relationship: "aunt", quote: "Mita di went with her" }],
      events: [{ type: "visit", date: null, dateText: null, person: "mita di", quote: "Mita di went with her" }],
      followUps: [],
    },
    transcript,
    [{ name: "Mita di", relationship: "neighbour" }],
  );
  assert.deepEqual(result.people, []);
  assert.equal(result.events[0].person, "Mita di");
  assert.equal(result.dropped, 0);
});

test("parseExtraction drops guessed relationships but keeps stated ones", () => {
  const reply = JSON.stringify({
    people: [
      { name: "Mita di", relationship: "Maa's associate", quote: "Mita di went with her" },
      { name: "Dr. Sen", relationship: "doctor", quote: "Dr. Sen said the report will come tomorrow" },
    ],
    events: [],
    followUps: [],
  });
  const result = parseExtraction(reply, transcript);
  assert.deepEqual(
    result.people.map((person) => [person.name, person.relationship]),
    [
      ["Mita di", null],
      ["Dr. Sen", "doctor"],
    ],
  );

  // The user can still type their own word for a relationship when saving.
  const edited = validateExtraction(
    {
      people: [{ name: "Mita di", relationship: "gardener", quote: "Mita di went with her" }],
      events: [],
      followUps: [],
    },
    transcript,
  );
  assert.equal(edited.people[0].relationship, "gardener");
});

test("validateExtraction uses the transcript's own word for the parent", () => {
  const english = validateExtraction(
    {
      people: [{ name: "মা", relationship: null, quote: "Maa's blood test was this morning" }],
      events: [{ type: "test", date: null, dateText: null, person: "মা", quote: "Maa's blood test was this morning" }],
      followUps: [{ question: "How did it go?", person: "মা", quote: "maybe ask how it went" }],
    },
    transcript,
  );
  assert.deepEqual(english.people, []);
  assert.equal(english.events[0].person, "Maa");
  assert.equal(english.followUps[0].person, "Maa");
  assert.equal(english.dropped, 0);

  const bengali = validateExtraction(
    {
      people: [],
      events: [
        { type: "test", date: null, dateText: null, person: "Maa", quote: "আজ সকালে ব্লাড টেস্ট হয়েছে" },
      ],
      followUps: [],
    },
    "মা বললেন আজ সকালে ব্লাড টেস্ট হয়েছে।",
  );
  assert.equal(bengali.events[0].person, "মা");
});

test("validateExtraction drops people whose names are not in the transcript", () => {
  const result = validateExtraction(
    {
      people: [{ name: "Rina", relationship: null, quote: "Mita di went with her" }],
      events: [{ type: "visit", date: null, dateText: null, person: "Rina", quote: "Mita di went with her" }],
      followUps: [{ question: "How is Rina?", person: "Rina", quote: "maybe ask how it went" }],
    },
    transcript,
  );
  assert.deepEqual(result.people, []);
  assert.equal(result.events[0].person, null);
  assert.equal(result.followUps[0].person, null);
  assert.equal(result.dropped, 1);
});

test("validateExtraction keeps the parent, pronouns and roles out of people", () => {
  const short = "Maa's blood test was this morning and the nurse called. She was nervous.";
  const result = validateExtraction(
    {
      people: [
        { name: "Maa", relationship: null, quote: "Maa's blood test was this morning" },
        { name: "She", relationship: null, quote: "She was nervous" },
        { name: "nurse", relationship: null, quote: "the nurse called" },
      ],
      events: [
        { type: "visit", date: null, dateText: null, person: "She", quote: "She was nervous" },
        { type: "test", date: null, dateText: null, person: "Maa", quote: "Maa's blood test was this morning" },
      ],
      followUps: [],
    },
    short,
  );
  assert.deepEqual(result.people, []);
  assert.equal(result.events[0].person, null);
  assert.equal(result.events[1].person, "Maa");
  assert.equal(result.dropped, 0);
});

test("validateExtraction accepts a relationship update for a known person only once", () => {
  const reply = {
    people: [{ name: "Mita di", relationship: "neighbour", quote: "Mita di went with her" }],
    events: [{ type: "visit", date: null, dateText: null, person: "mita di", quote: "Mita di went with her" }],
    followUps: [],
  };
  const added = validateExtraction(reply, transcript, [{ name: "Mita di", relationship: null }]);
  assert.deepEqual(added.people, [{ name: "Mita di", relationship: "neighbour", quote: "Mita di went with her" }]);
  assert.equal(added.events[0].person, "Mita di");
  assert.equal(added.dropped, 0);

  const alreadyKnown = validateExtraction(reply, transcript, [{ name: "Mita di", relationship: "neighbour" }]);
  assert.deepEqual(alreadyKnown.people, []);
  assert.equal(alreadyKnown.dropped, 0);

  const nothingNew = validateExtraction(
    {
      people: [{ name: "Mita di", relationship: null, quote: "Mita di went with her" }],
      events: [],
      followUps: [],
    },
    transcript,
    [{ name: "Mita di", relationship: null }],
  );
  assert.deepEqual(nothingNew.people, []);
  assert.equal(nothingNew.dropped, 0);
});

test("validateExtraction removes invalid items and caps list sizes", () => {
  const lines = Array.from({ length: 25 }, (_, i) => `Thing ${i} happened.`).join(" ");
  const events = Array.from({ length: 25 }, (_, i) => ({
    type: `thing ${i}`,
    date: null,
    dateText: null,
    person: null,
    quote: `Thing ${i} happened`,
  }));
  const result = validateExtraction({ people: [{}], events, followUps: [] }, lines);
  assert.equal(result.events.length, 20);
  assert.equal(result.dropped, 6);
});

test("parseExtraction corrects the model's dates from the spoken words", () => {
  const recap = "The scan is on 5 January. She saw the doctor last Friday.";
  const reply = JSON.stringify({
    people: [],
    events: [
      { type: "scan", timing: "future", date: "2026-01-05", dateText: "5 January", person: null, quote: "The scan is on 5 January" },
      { type: "doctor visit", timing: "past", date: "2026-12-21", dateText: "last Friday", person: null, quote: "She saw the doctor last Friday" },
    ],
    followUps: [],
  });
  const dates = parseExtraction(reply, recap, [], "2026-12-28").events.map((event) => event.date);
  assert.deepEqual(dates, ["2027-01-05", "2026-12-25"]);
});

test("validateExtraction keeps a date the user corrected", () => {
  const recap = "The scan is on 5 January.";
  const edited = { events: [{ type: "scan", date: "2027-01-06", dateText: "5 January", person: null, quote: "The scan is on 5 January" }] };
  assert.equal(validateExtraction(edited, recap).events[0].date, "2027-01-06");
});
