import type {
  DraftEvent,
  DraftFollowUp,
  DraftPerson,
  ExtractionResult,
  LanguageCode,
  SavedFollowUp,
  SavedMemory,
  SavedPerson,
} from "./memory";

export type SaveMemoryInput = {
  /** The same id on every try, so a lost reply can't save the recap twice. */
  id?: string;
  /** The made-up sample, which must not answer real questions. */
  sample?: boolean;
  transcript: string;
  language: LanguageCode;
  people: DraftPerson[];
  events: DraftEvent[];
  followUps: DraftFollowUp[];
};

export type SavedMemoryResult = {
  memory: SavedMemory;
  people: SavedPerson[];
  dropped: number;
  /** Older questions that this recap answered. */
  answered: SavedFollowUp[];
};

export type MemoryBook = {
  memories: SavedMemory[];
  people: SavedPerson[];
};

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? fallback);
  return body as T;
}

/** Missing on plain http, where a second try could then save twice. */
export const newRecapId = (): string | undefined => globalThis.crypto?.randomUUID?.();

function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
}

/** Asks the server to read a recap and finds people, events and follow-ups. */
export async function extractMemories(transcript: string, language: LanguageCode): Promise<ExtractionResult> {
  const response = await postJson("/api/extract", { transcript, language });
  const data = await readJson<Partial<ExtractionResult>>(response, "This recap couldn't be read. Try again.");
  return {
    people: Array.isArray(data.people) ? data.people : [],
    events: Array.isArray(data.events) ? data.events : [],
    followUps: Array.isArray(data.followUps) ? data.followUps : [],
    dropped: Number(data.dropped) || 0,
  };
}

/** Saves a checked recap and everything the user kept from it. */
export async function saveMemory(input: SaveMemoryInput): Promise<SavedMemoryResult> {
  const response = await postJson("/api/memories", input);
  return readJson<SavedMemoryResult>(response, "This memory couldn't be saved. Try again.");
}

/** Marks a question as answered, or opens it again. */
export async function setQuestionStatus(id: string, status: "open" | "done"): Promise<void> {
  const response = await fetch(`/api/follow-ups/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  await readJson(response, "This question couldn't be updated. Try again.");
}

/** Loads saved memories and the people directory. */
export async function loadMemories(): Promise<MemoryBook> {
  const response = await fetch("/api/memories", { cache: "no-store" }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  const data = await readJson<Partial<MemoryBook>>(response, "Saved memories couldn't be opened. Try again.");
  return {
    memories: Array.isArray(data.memories) ? data.memories : [],
    people: Array.isArray(data.people) ? data.people : [],
  };
}

export type MemoryUpdateInput = {
  transcript: string;
  events: Array<{
    id: string;
    type: string;
    date: string | null;
    dateText: string | null;
    person: string | null;
  }>;
  followUps: Array<{
    id: string;
    question: string;
    person: string | null;
  }>;
};

export type MemoryUpdateResult = {
  memory: SavedMemory;
  dropped: number;
};

/** Edits a saved memory in place (its briefings are cleared and regenerated). */
export async function updateMemoryById(memoryId: string, input: MemoryUpdateInput): Promise<MemoryUpdateResult> {
  const response = await fetch(`/api/memories/${encodeURIComponent(memoryId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  const body = await readJson<{ memory?: SavedMemory; dropped?: number }>(
    response,
    "This memory couldn't be updated. Try again.",
  );
  if (!body.memory) throw new Error("This memory couldn't be updated. Try again.");
  return { memory: body.memory, dropped: Number(body.dropped) || 0 };
}

/** Answers "Who is this?" for a person in the people map. */
export async function updatePersonRelationship(personId: string, relationship: string): Promise<SavedPerson> {
  const response = await fetch(`/api/people/${encodeURIComponent(personId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ relationship }),
  }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  const body = await readJson<{ person?: SavedPerson }>(response, "This person couldn't be updated. Try again.");
  if (!body.person) throw new Error("This person couldn't be updated. Try again.");
  return body.person;
}

/** Takes a name out of the people list. Recaps that mention it are not changed. */
export async function removePerson(personId: string): Promise<void> {
  const response = await fetch(`/api/people/${encodeURIComponent(personId)}`, { method: "DELETE" }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  await readJson(response, "This person couldn't be removed. Try again.");
}

export async function deleteMemoryById(id: string): Promise<void> {
  const response = await fetch(`/api/memories/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  await readJson<{ ok: boolean }>(response, "This memory couldn't be deleted. Try again.");
}
