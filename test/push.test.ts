import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReminders, cleanTarget, readReminderName, reminderName } from "../lib/push.ts";
import { eventReminders } from "../lib/push-client.ts";
import type { SavedMemory } from "../lib/memory.ts";

const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
const target = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys };
const NOW = Date.parse("2026-12-28T10:00:00Z");
const event = (id: string, date: string | null) => ({ id, type: "blood test", date, quote: id }) as SavedMemory["events"][number];
const memories = [{ id: "m1", events: [event("e1", "2026-12-29"), event("e2", null)] }] as unknown as SavedMemory[];

test("only the browsers' own push services are accepted", () => {
  assert.ok(cleanTarget(target));
  assert.ok(cleanTarget({ endpoint: "https://web.push.apple.com/abc", keys }));
  assert.ok(cleanTarget({ endpoint: "https://updates.push.services.mozilla.com/wpush/v2/abc", keys }));
  for (const endpoint of [
    "http://fcm.googleapis.com/x",
    "https://169.254.169.254/latest",
    "https://localhost/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user@fcm.googleapis.com/x",
    "nonsense",
  ]) {
    assert.equal(cleanTarget({ endpoint, keys }), null, endpoint);
  }
  assert.equal(cleanTarget({ endpoint: target.endpoint, keys: { p256dh: "x", auth: "y" } }), null);
  assert.equal(cleanTarget(null), null);
});

test("notification words come from saved memories, not from the request", () => {
  const at = NOW + 60_000;
  const made = buildReminders({
    requests: [
      { eventId: "e1", at, body: "injected", url: "https://evil.example" },
      { eventId: "e1", at },
      { eventId: "unknown", at },
      { eventId: "e2", at: NOW - 1 },
      { eventId: null, at },
      null,
    ],
    memories,
    language: "en-IN",
    target,
    now: NOW,
  });
  assert.deepEqual(made.map((item) => item.id), ["e1", "call"]);
  assert.equal(made[0].reminder.body, "Ask Maa about the blood test. Tap to hear it and talk.");
  assert.equal(made[0].reminder.url, "/?talk=m1");
});

test("reminder names carry the due minute and the owner, and nothing readable", () => {
  const name = reminderName("ab12", NOW, "e1-2", "0fa9");
  assert.deepEqual(readReminderName(name), { at: NOW, owner: "ab12", id: "e1-2" });
  assert.equal(readReminderName("../x.json"), null);
  assert.equal(readReminderName(".DS_Store"), null);
});

test("only events still to come get a reminder, at 7 pm on their day", () => {
  const now = new Date(2026, 11, 28, 20, 0).getTime();
  const list = eventReminders(
    [{ transcript: "", createdAt: "2026-12-28T06:00:00Z", events: [event("late", "2027-01-05"), event("next", "2026-12-29"), event("today", "2026-12-28"), event("none", null)] }],
    now,
  );
  assert.deepEqual(list.map((item) => item.eventId), ["next", "late"]);
  assert.equal(new Date(list[0].at).getHours(), 19);
});
