import assert from "node:assert/strict";
import { test } from "node:test";
import { readableDate, resolveEventDate, saysRelativeDay, spokenDates, type Timing } from "../lib/dates.ts";

const MONDAY = "2026-12-28";
const check = (cases: Array<[string, Timing, string[]]>, today = MONDAY) => {
  for (const [text, timing, expected] of cases) assert.deepEqual(spokenDates(text, today, timing), expected, `${text} (${timing})`);
};

test("dates across the new year get the right year", () => {
  check([
    ["The scan is on 5 January", "future", ["2027-01-05"]],
    ["The scan is on January 5th", "future", ["2027-01-05"]],
    ["Scan on 5 January", "unclear", ["2027-01-05"]],
    ["Scan on 5 January", "past", ["2027-01-05"]],
    ["She fell on 3 November", "past", ["2026-11-03"]],
    ["The wedding is on 1 August", "future", ["2027-08-01"]],
    ["The wedding was on 5 January 2026", "past", ["2026-01-05"]],
  ]);
  check([["She went on 30 December", "past", ["2026-12-30"]]], "2027-01-02");
});

test("weekdays are counted from today", () => {
  check([
    ["last Friday", "past", ["2026-12-25"]],
    ["last Monday", "past", ["2026-12-21"]],
    ["next Monday", "future", ["2027-01-04"]],
    ["The test is on Tuesday", "future", ["2026-12-29"]],
    ["The test was on Tuesday", "past", ["2026-12-22"]],
    ["It is on Monday", "today", ["2026-12-28"]],
    ["Something about Tuesday", "unclear", []],
    ["Tuesday, 29 December at ten", "future", ["2026-12-29"]],
  ]);
});

test("Bengali and Hindi dates work, including endings and native digits", () => {
  check([
    ["মঙ্গলবার blood test আছে", "future", ["2026-12-29"]],
    ["গত শুক্রবার ডাক্তারের কাছে গিয়েছিল", "past", ["2026-12-25"]],
    ["রবিবারে পুজো", "future", ["2027-01-03"]],
    ["১৪ ফেব্রুয়ারি রিয়ার বিয়ে", "future", ["2027-02-14"]],
    ["৫ জানুয়ারিতে scan", "future", ["2027-01-05"]],
    ["জানুয়ারির ৫ তারিখে scan", "future", ["2027-01-05"]],
    ["৫ তারিখে scan", "future", ["2027-01-05"]],
    ["মা আজ সকালে গিয়েছিল", "past", ["2026-12-28"]],
    ["আগামীকাল report আসবে", "future", ["2026-12-29"]],
    ["কাল report আসবে", "future", ["2026-12-29"]],
    ["কাল গিয়েছিল", "past", ["2026-12-27"]],
    ["সকাল দশটায়", "future", []],
    ["पिछले शुक्रवार को", "past", ["2026-12-25"]],
    ["मंगलवार को blood test है", "future", ["2026-12-29"]],
    ["5 जनवरी को", "future", ["2027-01-05"]],
    ["कल गई थीं", "past", ["2026-12-27"]],
    ["कल जाएँगी", "future", ["2026-12-29"]],
    ["परसों जाएँगी", "future", ["2026-12-30"]],
  ]);
});

test("phrases that name a month, week or day in a longer way", () => {
  check([
    ["मार्च की 5 तारीख को", "future", ["2027-03-05"]],
    ["মার্চ মাসের ৫ তারিখে", "future", ["2027-03-05"]],
    ["अगले महीने की 30 तारीख", "future", ["2027-01-30"]],
    ["আগামী মাসের ৩০ তারিখে", "future", ["2027-01-30"]],
    ["next month on the 30th", "future", ["2027-01-30"]],
    ["on the 30th of next month", "future", ["2027-01-30"]],
    ["next week on Tuesday", "future", ["2027-01-05"]],
    ["Tuesday next week", "future", ["2027-01-05"]],
    ["अगले हफ्ते मंगलवार", "future", ["2027-01-05"]],
    ["আগামী সপ্তাহে মঙ্গলবার", "future", ["2027-01-05"]],
    ["last week on Tuesday", "past", ["2026-12-22"]],
    ["कल रात पापा की ट्रेन है", "future", ["2026-12-29"]],
    ["कल रात बात हुई", "past", ["2026-12-27"]],
    ["the fever went away in two days", "past", []],
    ["The surgery was on 20 January", "past", ["2026-01-20"]],
    ["We are away from 5 to 7 January", "future", ["2027-01-05"]],
    ["the day before Friday", "future", ["2026-12-31"]],
    ["শুক্রবারের আগের দিন", "future", ["2026-12-31"]],
    ["a week from Tuesday", "future", ["2027-01-05"]],
    ["the day before yesterday", "past", ["2026-12-26"]],
  ]);
  check([["next week on Tuesday", "future", ["2026-12-29"]]], "2026-12-27");
});

test("relative days and counted days", () => {
  check([
    ["this morning", "past", ["2026-12-28"]],
    ["the day before yesterday", "past", ["2026-12-26"]],
    ["the day after tomorrow", "future", ["2026-12-30"]],
    ["two days ago", "past", ["2026-12-26"]],
    ["in 3 days", "future", ["2026-12-31"]],
    ["She may go to the market", "future", []],
    ["Take 5 tablets", "future", []],
  ]);
});

test("the model's date never beats the words that were said", () => {
  const base = { today: MONDAY, dateText: null as string | null };
  assert.equal(resolveEventDate({ ...base, quote: "scan on 5 January", modelDate: "2026-01-05", timing: "future" }), "2027-01-05");
  assert.equal(resolveEventDate({ ...base, quote: "saw the doctor", dateText: "last Friday", modelDate: "2026-12-21", timing: "past" }), "2026-12-25");
  assert.equal(
    resolveEventDate({ ...base, quote: "test was this morning and the report comes tomorrow", dateText: "tomorrow", modelDate: null, timing: "future" }),
    "2026-12-29",
  );
  assert.equal(resolveEventDate({ ...base, quote: "she will travel next week", dateText: "next week", modelDate: "2027-01-04", timing: "future" }), null);
  assert.equal(resolveEventDate({ ...base, quote: "during Saraswati Puja", modelDate: "2026-01-23", timing: "future" }), null);
  assert.equal(resolveEventDate({ ...base, quote: "during Saraswati Puja", modelDate: "2027-02-11", timing: "future" }), "2027-02-11");
});

test("a day nobody mentioned is not filled in", () => {
  const base = { today: MONDAY, dateText: null, quote: "blood test came back normal" };
  assert.equal(resolveEventDate({ ...base, modelDate: MONDAY, timing: "past" }), null);
  assert.equal(resolveEventDate({ ...base, modelDate: "2026-12-27", timing: "past" }), null);
});

test("readableDate includes the weekday", () => {
  assert.equal(readableDate("2027-01-05"), "Tuesday, 5 January 2027");
});

test("saysRelativeDay finds words that go stale", () => {
  for (const text of ["Her test is today.", "মা আজ গিয়েছিল", "কালকে report আসবে", "कल रिपोर्ट आएगी", "this morning"]) {
    assert.equal(saysRelativeDay(text), true, text);
  }
  for (const text of ["Her test is on Tuesday.", "সকালে ওষুধ খাবে", "আজকাল ভালো আছে", "बीच में कलम"]) {
    assert.equal(saysRelativeDay(text), false, text);
  }
});
