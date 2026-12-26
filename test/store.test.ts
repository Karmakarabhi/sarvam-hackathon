import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openStore, type MemoryStore, type SaveMemoryInput } from "../lib/store.ts";

function tempStore(): { store: MemoryStore; file: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), "call-maa-store-"));
  const file = path.join(dir, "test.db");
  const store = openStore(file);
  return {
    store,
    file,
    cleanup: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const transcript = "Maa's blood test was this morning and Mita di went with her. Ask how it went.";

function sample(overrides: Partial<SaveMemoryInput> = {}): SaveMemoryInput {
  return {
    transcript,
    language: "bn-IN",
    people: [{ name: "Mita di", relationship: null, quote: "Mita di went with her" }],
    events: [
      {
        type: "blood test",
        date: "2026-12-26",
        dateText: "this morning",
        person: "Mita di",
        quote: "Maa's blood test was this morning",
      },
    ],
    followUps: [{ question: "How did the blood test go?", person: "Maa", quote: "Ask how it went" }],
    ...overrides,
  };
}

test("saveMemory stores the transcript, people, events and follow-ups with source words", () => {
  const { store, file, cleanup } = tempStore();
  try {
    const memory = store.saveMemory(sample());
    assert.equal(memory.transcript, transcript);
    assert.equal(memory.language, "bn-IN");
    assert.equal(memory.events.length, 1);
    assert.equal(memory.followUps.length, 1);

    const people = store.listPeople();
    assert.deepEqual(
      people.map((person) => [person.name, person.relationship]),
      [["Mita di", null]],
    );

    assert.equal("quote" in people[0], false);

    const [event] = memory.events;
    assert.equal(event.type, "blood test");
    assert.equal(event.date, "2026-12-26");
    assert.equal(event.dateText, "this morning");
    assert.equal(event.person, "Mita di");
    assert.equal(event.personId, people[0].id);
    assert.equal(event.quote, "Maa's blood test was this morning");

    const [followUp] = memory.followUps;
    assert.equal(followUp.question, "How did the blood test go?");
    assert.equal(followUp.status, "open");
    assert.equal(followUp.person, "Maa");
    assert.equal(followUp.personId, null);
    assert.equal(followUp.quote, "Ask how it went");

    assert.deepEqual(store.getMemory(memory.id), memory);
    assert.deepEqual(store.listMemories(), [memory]);

    // Memories survive a restart.
    store.close();
    const reopened = openStore(file);
    try {
      assert.deepEqual(reopened.listMemories(), [memory]);
      assert.equal(reopened.listPeople().length, 1);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test("a person mentioned again is reused, not duplicated, and gains a relationship", () => {
  const { store, cleanup } = tempStore();
  try {
    store.saveMemory(sample());
    const second = store.saveMemory(
      sample({
        transcript: "Mita di is our neighbour. Maa's sugar is fine.",
        people: [{ name: "  mita   DI ", relationship: "neighbour", quote: "Mita di is our neighbour" }],
        events: [
          {
            type: "sugar check",
            date: null,
            dateText: null,
            person: "mita di",
            quote: "Maa's sugar is fine",
          },
        ],
        followUps: [],
      }),
    );

    const people = store.listPeople();
    assert.equal(people.length, 1);
    assert.equal(people[0].name, "Mita di");
    assert.equal(people[0].relationship, "neighbour");
    assert.equal(second.events[0].person, "Mita di");
    assert.equal(second.events[0].personId, people[0].id);
    assert.equal(store.listMemories().length, 2);
  } finally {
    cleanup();
  }
});

test("deleting a memory removes its events and follow-ups but keeps people", () => {
  const { store, file, cleanup } = tempStore();
  try {
    const memory = store.saveMemory(sample());
    assert.equal(store.deleteMemory("missing"), false);
    assert.equal(store.deleteMemory(memory.id), true);
    assert.equal(store.getMemory(memory.id), null);
    assert.deepEqual(store.listMemories(), []);
    const [person] = store.listPeople();
    assert.equal(person.name, "Mita di");
    assert.equal("quote" in person, false);

    const check = new DatabaseSync(file);
    try {
      const events = check.prepare("SELECT COUNT(*) AS count FROM events").get() as { count: number };
      const followUps = check.prepare("SELECT COUNT(*) AS count FROM follow_ups").get() as { count: number };
      const people = check.prepare("SELECT COUNT(*) AS count FROM people").get() as { count: number };
      assert.equal(events.count, 0);
      assert.equal(followUps.count, 0);
      assert.equal(people.count, 1);
    } finally {
      check.close();
    }
  } finally {
    cleanup();
  }
});
