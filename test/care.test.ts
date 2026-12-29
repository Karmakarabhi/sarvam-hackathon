import assert from "node:assert/strict";
import { test } from "node:test";
import { condolence, maaDied, recentDeath, soundsUrgent, splitPlans, urgentRecap } from "../lib/care.ts";
import type { SavedMemory } from "../lib/memory.ts";

const at = "2026-12-28T06:00:00Z";
const recap = (transcript: string, createdAt = at, status = "open") => ({ transcript, createdAt, followUps: [{ status }] });

test("signs of an emergency are recognised in all three languages", () => {
  for (const text of [
    "Maa has chest pain and her left arm is numb",
    "she can't breathe properly",
    "Baba is not responding",
    "She fell and passed out",
    "মায়ের সকাল থেকে বুকে ব্যথা, নিঃশ্বাস নিতে কষ্ট হচ্ছে।",
    "মায়ের বুকে খুব ব্যথা করছে",
    "মা অজ্ঞান হয়ে গেছে",
    "মায়ের chest pain হচ্ছে",
    "माँ के सीने में बहुत दर्द है",
    "माँ को सांस लेने में तकलीफ हो रही है",
    "पापा बेहोश हो गए",
  ]) assert.equal(soundsUrgent(text), true, text);
});

test("denied, old or ordinary complaints raise no alarm", () => {
  for (const text of [
    "Maa has no chest pain now",
    "She had a heart attack two years ago",
    "Her knee pain is better",
    "মায়ের বুকে ব্যথা নেই",
    "মায়ের হাঁটুর ব্যথা কমেছে",
    "माँ को सीने में दर्द नहीं है",
    "माँ को बुखार है",
    "She swam breaststroke",
    "",
  ]) assert.equal(soundsUrgent(text), false, text);
});

test("an urgent recap stops counting after a day or once it is answered", () => {
  const urgent = recap("Maa has chest pain");
  assert.equal(urgentRecap([urgent], "2026-12-29"), urgent);
  assert.equal(urgentRecap([urgent], "2026-12-30"), null);
  assert.equal(urgentRecap([recap("Maa has chest pain", at, "done")], "2026-12-28"), null);
});

test("a death is noticed for a month", () => {
  assert.equal(recentDeath([recap("Baba passed away on Friday")], "2026-12-28"), true);
  assert.equal(recentDeath([recap("ঠাকুমা মারা গেছেন")], "2026-12-28"), true);
  assert.equal(recentDeath([recap("दादी नहीं रहीं")], "2026-12-28"), true);
  assert.equal(recentDeath([recap("Baba passed away")], "2027-03-01"), false);
  assert.equal(recentDeath([recap("Maa is fine")], "2026-12-28"), false);
});

test("a cancelled or moved plan replaces the older one", () => {
  const memory = (createdAt: string, transcript: string, events: [string, string | null, string][]) =>
    ({ createdAt, transcript, events: events.map(([type, date, quote]) => ({ type, date, quote })) }) as unknown as SavedMemory;
  const older = memory("2026-12-27T06:00:00Z", "Blood test on Wednesday. Scan on Friday. Wedding on 14 February.", [
    ["blood test", "2026-12-30", "Blood test on Wednesday"],
    ["scan", "2027-01-01", "Scan on Friday"],
    ["wedding", "2027-02-14", "Wedding on 14 February"],
  ]);
  const cancelled = memory(at, "The blood test is cancelled.", [["blood test (cancelled)", null, "The blood test is cancelled"]]);
  const moved = memory(at, "The scan has been moved to Saturday.", [["scan", "2027-01-02", "The scan has been moved to Saturday"]]);
  const dates = (list: SavedMemory[]) => splitPlans(list).standing.map((event) => event.date).sort();
  assert.deepEqual(dates([older]), ["2026-12-30", "2027-01-01", "2027-02-14"]);
  assert.deepEqual(dates([cancelled, older]), ["2027-01-01", "2027-02-14"]);
  assert.deepEqual(dates([moved, older]), ["2026-12-30", "2027-01-02", "2027-02-14"]);
  // A second scan with no word of a change is simply another scan.
  const second = memory(at, "Another scan on Saturday.", [["scan", "2027-01-02", "Another scan on Saturday"]]);
  assert.equal(dates([second, older]).length, 4);
});

test("Maa's own death is told apart from a death near her", () => {
  const died = (transcript: string) => maaDied([{ transcript }]);
  for (const text of [
    "Maa passed away last night.",
    "My mother has died.",
    "We lost her. Maa is no more.",
    "মা কাল রাতে মারা গেছেন।",
    "আমার মা আর নেই।",
    "माँ का कल निधन हो गया।",
    "मेरी माँ कल गुज़र गईं।",
  ]) assert.equal(died(text), true, text);
  for (const text of [
    "Maa's mother passed away.",
    "Maa said her friend passed away.",
    "The neighbour's mother died.",
    "Riya called and her mom passed away.",
    "Baba passed away. Maa is alone.",
    "মায়ের মা মারা গেছেন।",
    "ঠাকুমা মারা গেছেন। মা খুব কাঁদছে।",
    "माँ की सहेली का निधन हो गया।",
    "दादी गुज़र गईं। माँ रो रही हैं।",
  ]) assert.equal(died(text), false, text);
});

test("after Maa's death, nobody is told what to ask her", () => {
  const gone = [{ transcript: "Maa passed away last night." }];
  for (const [question, language] of [
    ["What should I ask Maa today?", "en-IN"],
    ["মাকে কী জিজ্ঞেস করব?", "bn-IN"],
    ["माँ से क्या पूछूँ?", "hi-IN"],
  ] as const) {
    assert.notEqual(condolence(gone, question, language), "");
    assert.equal(condolence([{ transcript: "Maa is fine." }], question, language), "");
  }
  assert.equal(condolence(gone, "When was her birthday?", "en-IN"), "");
});
