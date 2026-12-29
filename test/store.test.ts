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

test("briefings are stored per language, listed without bytes and deleted with the memory", () => {
  const { store, file } = tempStore();
  try {
    const memory = store.saveMemory(sample());
    assert.deepEqual(memory.briefings, []);

    const script = store.saveBriefingScript(memory.id, {
      language: "bn-IN",
      text: "মায়ের আজ সকালে রক্ত পরীক্ষা হয়েছে। জিজ্ঞেস করুন, পরীক্ষাটা কেমন হলো।",
    });
    assert.equal(script.language, "bn-IN");
    assert.equal(script.hasAudio, false);
    assert.equal(store.getBriefingAudio(memory.id, "bn-IN"), null);

    const audio = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
    const withAudio = store.saveBriefingAudio(memory.id, "bn-IN", { audio, mimeType: "audio/mpeg" });
    assert.equal(withAudio.hasAudio, true);
    assert.deepEqual(store.getMemory(memory.id)?.briefings, [withAudio]);
    assert.deepEqual(store.getBriefingAudio(memory.id, "bn-IN"), { audio, mimeType: "audio/mpeg" });

    // The memory list carries only summary fields, never the audio bytes.
    const listed = store.listMemories();
    assert.deepEqual(listed[0].briefings, [withAudio]);
    assert.equal("audio" in listed[0].briefings[0], false);

    // A second language sits beside the first.
    store.saveBriefingScript(memory.id, { language: "en-IN", text: "Maa had a blood test this morning." });
    assert.deepEqual(
      store.getMemory(memory.id)?.briefings.map((briefing) => [briefing.language, briefing.hasAudio]),
      [
        ["bn-IN", true],
        ["en-IN", false],
      ],
    );

    // Rewriting a script clears its old clip until new audio is saved.
    store.saveBriefingScript(memory.id, { language: "bn-IN", text: "নতুন ব্রিফিং।" });
    assert.equal(store.getBriefingAudio(memory.id, "bn-IN"), null);
    store.saveBriefingAudio(memory.id, "bn-IN", { audio, mimeType: "audio/mpeg" });

    // Briefings survive a restart.
    store.close();
    const reopened = openStore(file);
    try {
      assert.deepEqual(reopened.getBriefingAudio(memory.id, "bn-IN"), { audio, mimeType: "audio/mpeg" });
      assert.equal(reopened.getMemory(memory.id)?.briefings[0].hasAudio, true);
    } finally {
      reopened.close();
    }

    // Deleting the memory cascades to its briefings.
    const again = openStore(file);
    try {
      assert.equal(again.deleteMemory(memory.id), true);
      assert.equal(again.getBriefingAudio(memory.id, "bn-IN"), null);
      assert.deepEqual(again.listMemories(), []);
    } finally {
      again.close();
    }
    const check = new DatabaseSync(file);
    try {
      const count = check.prepare("SELECT COUNT(*) AS count FROM briefings").get() as { count: number };
      assert.equal(count.count, 0);
    } finally {
      check.close();
    }
  } finally {
    rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test("updateMemory replaces transcript, events and follow-ups and clears stale briefings", () => {
  const { store, file, cleanup } = tempStore();
  try {
    const memory = store.saveMemory(sample());
    const [person] = store.listPeople();
    store.saveBriefingScript(memory.id, { language: "bn-IN", text: "পুরনো ব্রিফিং" });
    store.saveBriefingAudio(memory.id, "bn-IN", {
      audio: new Uint8Array([1, 2, 3]),
      mimeType: "audio/mpeg",
    });

    const updated = store.updateMemory(memory.id, {
      transcript: "Mita di had a sugar test this morning. Ask how it went.",
      language: "bn-IN",
      events: [
        {
          type: "sugar test",
          date: "2026-12-27",
          dateText: "this morning",
          person: "Mita di",
          quote: "Mita di had a sugar test this morning",
        },
      ],
      followUps: [{ question: "How did the sugar test go?", person: "Mita di", quote: "Ask how it went" }],
    });

    assert.ok(updated);
    assert.equal(updated.transcript, "Mita di had a sugar test this morning. Ask how it went.");
    assert.equal(updated.events.length, 1);
    assert.equal(updated.events[0].type, "sugar test");
    assert.equal(updated.events[0].person, "Mita di");
    assert.equal(updated.events[0].personId, person.id);
    assert.equal(updated.followUps.length, 1);
    assert.equal(updated.followUps[0].question, "How did the sugar test go?");
    assert.deepEqual(updated.briefings, []);
    assert.equal(store.getBriefingAudio(memory.id, "bn-IN"), null);
    assert.equal(store.getMemory(memory.id)?.events.length, 1);
    assert.equal(store.listPeople().length, 1);

    const updatedAgain = store.updateMemory(memory.id, {
      transcript: "Mita di had a sugar test this morning. Ask how it went.",
      language: "bn-IN",
      events: [],
      followUps: [],
    });
    assert.equal(updatedAgain?.events.length, 0);
    assert.equal(updatedAgain?.followUps.length, 0);

    assert.equal(
      store.updateMemory("missing", { transcript: "x", language: "bn-IN", events: [], followUps: [] }),
      null,
    );

    // The updated memory survives a restart.
    store.close();
    const reopened = openStore(file);
    try {
      const read = reopened.getMemory(memory.id);
      assert.equal(read?.events.length, 0);
      assert.equal(read?.transcript, "Mita di had a sugar test this morning. Ask how it went.");
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test("a person's relationship can be set once and kept with the people map", () => {
  const { store, file } = tempStore();
  try {
    store.saveMemory(sample());
    const [person] = store.listPeople();
    assert.equal(person.relationship, null);

    const updated = store.setPersonRelationship(person.id, "neighbour");
    assert.equal(updated?.id, person.id);
    assert.equal(updated?.name, "Mita di");
    assert.equal(updated?.relationship, "neighbour");
    assert.equal(store.setPersonRelationship("missing", "friend"), null);
    assert.equal(store.listPeople()[0].relationship, "neighbour");

    // The relationship survives a restart and later memories reuse it.
    store.close();
    const reopened = openStore(file);
    try {
      assert.equal(reopened.listPeople()[0].relationship, "neighbour");
      const second = reopened.saveMemory(
        sample({
          transcript: "Mita di came again.",
          people: [{ name: "Mita di", relationship: null, quote: "Mita di came again" }],
          events: [],
          followUps: [],
        }),
      );
      assert.ok(second.id);
      assert.equal(reopened.listPeople()[0].relationship, "neighbour");
      assert.equal(reopened.setPersonRelationship(person.id, "family friend")?.relationship, "family friend");
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test("briefing writes require an existing memory and an existing script", () => {
  const { store, cleanup } = tempStore();
  try {
    assert.throws(
      () => store.saveBriefingScript("missing", { language: "bn-IN", text: "কিছুই না।" }),
      /no longer exists/,
    );
    const memory = store.saveMemory(sample());
    assert.throws(
      () => store.saveBriefingAudio(memory.id, "hi-IN", { audio: new Uint8Array([1]), mimeType: "audio/mpeg" }),
      /has not been written/,
    );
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

test("removing a person keeps the recap and the name said in it", () => {
  const { store, cleanup } = tempStore();
  try {
    const memory = store.saveMemory(sample());
    const [person] = store.listPeople();
    assert.equal(store.deletePerson(person.id), true);
    assert.equal(store.deletePerson(person.id), false);
    assert.deepEqual(store.listPeople(), []);
    const [event] = store.getMemory(memory.id)?.events ?? [];
    assert.equal(event.person, "Mita di");
    assert.equal(event.personId, null);
  } finally {
    cleanup();
  }
});
