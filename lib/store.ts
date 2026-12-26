import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizeName } from "./memory.ts";
import type {
  DraftEvent,
  DraftFollowUp,
  DraftPerson,
  FollowUpStatus,
  LanguageCode,
  SavedEvent,
  SavedFollowUp,
  SavedMemory,
  SavedPerson,
} from "./memory";

export type SaveMemoryInput = {
  transcript: string;
  language: LanguageCode;
  people: DraftPerson[];
  events: DraftEvent[];
  followUps: DraftFollowUp[];
};

export type MemoryStore = {
  saveMemory(input: SaveMemoryInput): SavedMemory;
  getMemory(id: string): SavedMemory | null;
  listMemories(): SavedMemory[];
  deleteMemory(id: string): boolean;
  listPeople(): SavedPerson[];
  close(): void;
};

type SessionRow = {
  id: string;
  transcript: string;
  language: string;
  created_at: string;
};

type PersonRow = {
  id: string;
  name: string;
  name_key: string;
  relationship: string | null;
  created_at: string;
};

type EventRow = {
  id: string;
  session_id: string;
  type: string;
  date: string | null;
  date_text: string | null;
  person_id: string | null;
  person: string | null;
  quote: string;
  created_at: string;
};

type FollowUpRow = {
  id: string;
  session_id: string;
  question: string;
  status: string;
  person_id: string | null;
  person: string | null;
  quote: string;
  created_at: string;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  transcript TEXT NOT NULL,
  language TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  relationship TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  date TEXT,
  date_text TEXT,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  person_name TEXT,
  quote TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS follow_ups (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  person_name TEXT,
  quote TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS events_session ON events(session_id);
CREATE INDEX IF NOT EXISTS follow_ups_session ON follow_ups(session_id);
`;

const toPerson = (row: PersonRow): SavedPerson => ({
  id: row.id,
  name: row.name,
  relationship: row.relationship,
  createdAt: row.created_at,
});

const toEvent = (row: EventRow): SavedEvent => ({
  id: row.id,
  sessionId: row.session_id,
  type: row.type,
  date: row.date,
  dateText: row.date_text,
  personId: row.person_id,
  person: row.person,
  quote: row.quote,
  createdAt: row.created_at,
});

const toFollowUp = (row: FollowUpRow): SavedFollowUp => ({
  id: row.id,
  sessionId: row.session_id,
  question: row.question,
  status: (row.status === "asked" || row.status === "done" ? row.status : "open") as FollowUpStatus,
  personId: row.person_id,
  person: row.person,
  quote: row.quote,
  createdAt: row.created_at,
});

const SESSION_COLUMNS = "id, transcript, language, created_at";
const EVENT_SELECT = `
  SELECT e.id, e.session_id, e.type, e.date, e.date_text, e.person_id,
         COALESCE(p.name, e.person_name) AS person, e.quote, e.created_at
  FROM events e LEFT JOIN people p ON p.id = e.person_id
`;
const FOLLOW_UP_SELECT = `
  SELECT f.id, f.session_id, f.question, f.status, f.person_id,
         COALESCE(p.name, f.person_name) AS person, f.quote, f.created_at
  FROM follow_ups f LEFT JOIN people p ON p.id = f.person_id
`;

/** Opens (or creates) the SQLite database that holds memories. */
export function openStore(file: string): MemoryStore {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);

  const sessionById = db.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = ?`);
  const allSessions = db.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions ORDER BY created_at DESC, rowid DESC`);
  const eventsForSession = db.prepare(`${EVENT_SELECT} WHERE e.session_id = ? ORDER BY e.rowid`);
  const allEvents = db.prepare(`${EVENT_SELECT} ORDER BY e.rowid`);
  const followUpsForSession = db.prepare(`${FOLLOW_UP_SELECT} WHERE f.session_id = ? ORDER BY f.rowid`);
  const allFollowUps = db.prepare(`${FOLLOW_UP_SELECT} ORDER BY f.rowid`);
  const allPeople = db.prepare("SELECT id, name, name_key, relationship, created_at FROM people ORDER BY created_at, rowid");
  const personByKey = db.prepare("SELECT id, name, name_key, relationship, created_at FROM people WHERE name_key = ?");
  const insertSession = db.prepare("INSERT INTO sessions (id, transcript, language, created_at) VALUES (?, ?, ?, ?)");
  const insertPerson = db.prepare(
    "INSERT INTO people (id, name, name_key, relationship, created_at) VALUES (?, ?, ?, ?, ?)",
  );
  const fillPerson = db.prepare("UPDATE people SET relationship = COALESCE(relationship, ?) WHERE id = ?");
  const insertEvent = db.prepare(
    "INSERT INTO events (id, session_id, type, date, date_text, person_id, person_name, quote, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const insertFollowUp = db.prepare(
    "INSERT INTO follow_ups (id, session_id, question, status, person_id, person_name, quote, created_at) VALUES (?, ?, ?, 'open', ?, ?, ?, ?)",
  );
  const deleteSession = db.prepare("DELETE FROM sessions WHERE id = ?");

  function hydrate(session: SessionRow): SavedMemory {
    const events = (eventsForSession.all(session.id) as unknown as EventRow[]).map(toEvent);
    const followUps = (followUpsForSession.all(session.id) as unknown as FollowUpRow[]).map(toFollowUp);
    return {
      id: session.id,
      transcript: session.transcript,
      language: session.language as LanguageCode,
      createdAt: session.created_at,
      events,
      followUps,
    };
  }

  return {
    saveMemory(input) {
      const now = new Date().toISOString();
      const sessionId = randomUUID();
      const known = new Map<string, { id: string; name: string }>();

      const findPerson = (name: string) => {
        const key = normalizeName(name);
        if (!key) return null;
        const cached = known.get(key);
        if (cached) return cached;
        const row = personByKey.get(key) as unknown as PersonRow | undefined;
        if (!row) return null;
        const found = { id: row.id, name: row.name };
        known.set(key, found);
        return found;
      };

      db.exec("BEGIN IMMEDIATE");
      try {
        insertSession.run(sessionId, input.transcript, input.language, now);

        for (const person of input.people) {
          const name = person.name.trim();
          const key = normalizeName(name);
          if (!key) continue;
          const existing = personByKey.get(key) as unknown as PersonRow | undefined;
          if (existing) {
            fillPerson.run(person.relationship, existing.id);
            known.set(key, { id: existing.id, name: existing.name });
            continue;
          }
          const id = randomUUID();
          insertPerson.run(id, name, key, person.relationship, now);
          known.set(key, { id, name });
        }

        for (const event of input.events) {
          const person = event.person ? findPerson(event.person) : null;
          insertEvent.run(
            randomUUID(),
            sessionId,
            event.type,
            event.date,
            event.dateText,
            person?.id ?? null,
            person?.name ?? event.person ?? null,
            event.quote,
            now,
          );
        }

        for (const followUp of input.followUps) {
          const person = followUp.person ? findPerson(followUp.person) : null;
          insertFollowUp.run(
            randomUUID(),
            sessionId,
            followUp.question,
            person?.id ?? null,
            person?.name ?? followUp.person ?? null,
            followUp.quote,
            now,
          );
        }

        db.exec("COMMIT");
      } catch (error) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Keep the original error if the transaction already closed.
        }
        throw error;
      }

      const session = sessionById.get(sessionId) as unknown as SessionRow | undefined;
      if (!session) throw new Error("The saved memory could not be read back.");
      return hydrate(session);
    },

    getMemory(id) {
      const session = sessionById.get(id) as unknown as SessionRow | undefined;
      return session ? hydrate(session) : null;
    },

    listMemories() {
      const sessions = allSessions.all() as unknown as SessionRow[];
      const events = allEvents.all() as unknown as EventRow[];
      const followUps = allFollowUps.all() as unknown as FollowUpRow[];
      const byId = new Map<string, SavedMemory>();
      const list = sessions.map((session) => {
        const memory: SavedMemory = {
          id: session.id,
          transcript: session.transcript,
          language: session.language as LanguageCode,
          createdAt: session.created_at,
          events: [],
          followUps: [],
        };
        byId.set(session.id, memory);
        return memory;
      });
      for (const event of events) byId.get(event.session_id)?.events.push(toEvent(event));
      for (const followUp of followUps) byId.get(followUp.session_id)?.followUps.push(toFollowUp(followUp));
      return list;
    },

    deleteMemory(id) {
      const result = deleteSession.run(id);
      return Number(result.changes) > 0;
    },

    listPeople() {
      return (allPeople.all() as unknown as PersonRow[]).map(toPerson);
    },

    close() {
      db.close();
    },
  };
}

const DEFAULT_DB = path.join(process.cwd(), "data", "call-maa.db");
const holder = globalThis as unknown as { __callMaaStore?: MemoryStore };

/** The app's shared store. Kept on globalThis so dev reloads reuse one connection. */
export function getStore(): MemoryStore {
  if (!holder.__callMaaStore) {
    holder.__callMaaStore = openStore(process.env.CALL_MAA_DB_PATH || DEFAULT_DB);
  }
  return holder.__callMaaStore;
}
