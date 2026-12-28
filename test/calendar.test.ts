import assert from "node:assert/strict";
import { test } from "node:test";
import { askTime, buildCalendarFile } from "../lib/calendar.ts";

const entry = {
  uid: "ask-1",
  start: "2026-12-29T19:00",
  minutes: 15,
  title: "Call Maa: ask about blood test, scan",
  description: "মঙ্গলবার মায়ের blood test আছে, মিতাদি সঙ্গে যাবে; ডাক্তার রায়ের কাছে গিয়েছিল\nHear your briefing",
  url: "https://example.com/?play=latest",
  alertBefore: 0,
};

test("the calendar file is on the event's evening and alerts at that time", () => {
  const file = buildCalendarFile(entry);
  assert.match(file, /\r\nDTSTART:20261229T190000\r\n/);
  assert.match(file, /\r\nTRIGGER:-PT0M\r\n/);
  assert.match(file, /SUMMARY:Call Maa: ask about blood test\\, scan/);
});

test("long Bengali lines are folded without losing any text", () => {
  const file = buildCalendarFile(entry);
  for (const line of file.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(file.replace(/\r\n /g, "").includes("মিতাদি সঙ্গে যাবে\\; ডাক্তার রায়ের কাছে গিয়েছিল\\nHear your briefing"));
});

test("askTime never picks a time that has passed", () => {
  assert.equal(askTime("2027-01-05", new Date(2026, 11, 28, 21, 0)), "2027-01-05T19:00");
  assert.equal(askTime("2026-12-28", new Date(2026, 11, 28, 10, 0)), "2026-12-28T19:00");
  assert.equal(askTime("2026-12-28", new Date(2026, 11, 28, 20, 0)), "2026-12-29T19:00");
});
