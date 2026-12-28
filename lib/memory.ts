import { cancelledType, isCancelled } from "./care.ts";
import { resolveEventDate, saysRelativeDay, weekdayName, type Timing } from "./dates.ts";
import type { LanguageCode } from "./languages";

export type { LanguageCode };

export type FollowUpStatus = "open" | "asked" | "done";

/** A person as first heard in a recap, before it is saved. */
export type DraftPerson = {
  name: string;
  relationship: string | null;
  quote: string;
};

/** Something that happened or is planned, before it is saved. */
export type DraftEvent = {
  type: string;
  date: string | null;
  dateText: string | null;
  person: string | null;
  quote: string;
};

/** A question worth asking on the next call, before it is saved. */
export type DraftFollowUp = {
  question: string;
  person: string | null;
  quote: string;
};

export type Extraction = {
  people: DraftPerson[];
  events: DraftEvent[];
  followUps: DraftFollowUp[];
};

/** What the model gave us, after checking every quote against the transcript. */
export type ExtractionResult = Extraction & { dropped: number };

export type SavedPerson = {
  id: string;
  name: string;
  relationship: string | null;
  createdAt: string;
};

export type SavedEvent = {
  id: string;
  sessionId: string;
  type: string;
  date: string | null;
  dateText: string | null;
  personId: string | null;
  person: string | null;
  quote: string;
  createdAt: string;
};

export type SavedFollowUp = {
  id: string;
  sessionId: string;
  question: string;
  status: FollowUpStatus;
  personId: string | null;
  person: string | null;
  quote: string;
  createdAt: string;
};

export type BriefingSummary = {
  language: LanguageCode;
  text: string;
  createdAt: string;
  hasAudio: boolean;
};

export type SavedMemory = {
  id: string;
  transcript: string;
  language: LanguageCode;
  createdAt: string;
  events: SavedEvent[];
  followUps: SavedFollowUp[];
  briefings: BriefingSummary[];
};

export const LIMITS = {
  transcript: 20_000,
  name: 80,
  relationship: 80,
  type: 80,
  dateText: 80,
  question: 240,
  quote: 1_000,
  people: 20,
  events: 20,
  followUps: 20,
} as const;

export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  "bn-IN": "Bengali (English words are often mixed in)",
  "hi-IN": "Hindi (English words are often mixed in)",
  "en-IN": "English (Indian English)",
};

/** JSON schema sent to Sarvam's structured output. */
export const EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["people", "events", "followUps"],
  properties: {
    people: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "relationship", "quote"],
        properties: {
          name: { type: "string" },
          relationship: { type: ["string", "null"] },
          quote: { type: "string" },
        },
      },
    },
    events: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "timing", "date", "dateText", "person", "quote"],
        properties: {
          type: { type: "string" },
          timing: { type: "string", enum: ["past", "today", "future", "unclear"] },
          date: { type: ["string", "null"] },
          dateText: { type: ["string", "null"] },
          person: { type: ["string", "null"] },
          quote: { type: "string" },
        },
      },
    },
    followUps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "person", "quote"],
        properties: {
          question: { type: "string" },
          person: { type: ["string", "null"] },
          quote: { type: "string" },
        },
      },
    },
  },
} as const;

/** Today's date in India as YYYY-MM-DD, used to resolve words like "yesterday". */
export function todayInIndia(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// Zero-width joiners and marks vary between spellings of the same word.
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

export function normalizeName(name: string): string {
  return name.normalize("NFC").replace(INVISIBLE, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const collapsed = value.replace(/\s+/g, " ").trim();
  // Count code points so a cut never splits an emoji or an Indic syllable.
  const chars = Array.from(collapsed);
  return chars.length > max ? chars.slice(0, max).join("").trim() : collapsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Word = { text: string; start: number; end: number };

/** Splits text into words (letters, digits and vowel signs) with their positions. */
function words(text: string): Word[] {
  const result: Word[] = [];
  // \p{M} keeps Indic vowel signs attached to their letters, and joiners stay
  // inside the word so a ZWJ spelling does not split it in two.
  for (const match of text.matchAll(/[\p{L}\p{N}\p{M}\u200B-\u200D\u2060\uFEFF]+/gu)) {
    const cleaned = match[0].replace(INVISIBLE, "").normalize("NFC").toLowerCase();
    if (!cleaned) continue;
    result.push({
      text: cleaned,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return result;
}

/**
 * Finds the words a memory came from. Matching ignores case, punctuation and
 * spacing, then returns the exact slice of the transcript so it can be shown
 * back to the user. Returns null if the quote is not in the transcript.
 */
export function findQuote(transcript: string, quote: string): string | null {
  if (!quote.trim()) return null;
  const source = words(transcript);
  const wanted = words(quote);
  if (wanted.length === 0 || wanted.length > source.length) return null;

  for (let start = 0; start + wanted.length <= source.length; start++) {
    let matches = true;
    for (let offset = 0; offset < wanted.length; offset++) {
      if (source[start + offset].text !== wanted[offset].text) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return transcript.slice(source[start].start, source[start + wanted.length - 1].end);
    }
  }
  return null;
}

function timingOf(value: unknown): Timing {
  return value === "past" || value === "today" || value === "future" ? value : "unclear";
}

/** Accepts only a real calendar date written as YYYY-MM-DD. */
export function isoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export type KnownPerson = { name: string; relationship: string | null };

const PARENT_NAMES = new Set(["maa", "ma", "mom", "mother", "mum", "মা", "माँ", "मां", "माता", "मा"]);
const PRONOUN_NAMES = new Set([
  "she",
  "he",
  "her",
  "him",
  "they",
  "them",
  "i",
  "me",
  "we",
  "us",
  "you",
  "user",
  "the user",
  "someone",
  "somebody",
  "nobody",
]);
const ROLE_NAMES = new Set([
  "doctor",
  "dr",
  "nurse",
  "neighbour",
  "neighbor",
  "didi",
  "ডাক্তার",
  "নার্স",
  "প্রতিবেশী",
  "দিদি",
  "डॉक्टर",
  "नर्स",
  "पड़ोसी",
  "दीदी",
]);
const NOT_A_PERSON = new Set([...PARENT_NAMES, ...PRONOUN_NAMES, ...ROLE_NAMES]);

// Model-suggested relationships must name a real kind of relationship, so a
// guess like "Maa's associate" from "went with her" is thrown away.
const RELATIONSHIP_WORD =
  /(?:\b(?:mother|father|parent|mum|mummy|mom|mommy|dad|daddy|papa|sister|brother|sibling|aunt|aunty|auntie|uncle|grandmother|grandfather|grandma|grandpa|grandparent|cousin|niece|nephew|daughter|son|child|wife|husband|spouse|in-law|neighbou?r|friend|doctor|nurse|teacher|caregiver|caretaker|helper|colleague|coworker|boss|manager|priest|driver|cook|maid|relative|family|well-wisher|landlord|tenant|guard|pharmacist|dentist|therapist|tutor|classmate|roommate)\b|মা|বাবা|দিদি|দাদা|দাদি|দাদু|কাকা|কাকি|পিসি|মাসি|মামা|মামি|চাচা|চাচি|ভাই|বোন|নানা|নানু|স্বামী|স্ত্রী|ছেলে|মেয়ে|প্রতিবেশী|ডাক্তার|নার্স|বন্ধু|শিক্ষক|আত্মীয়|পরিবার|माँ|मां|माता|पिता|पापा|मम्मी|दीदी|भाई|बहन|दादी|दादा|नानी|नाना|चाचा|चाची|मामा|मामी|बुआ|मौसी|पत्नी|पति|बेटा|बेटी|पड़ोसी|डॉक्टर|नर्स|दोस्त|शिक्षक|रिश्तेदार|परिवार)/iu;
const VAGUE_RELATIONSHIP = /\b(?:associate|companion|attendant|escort|accompanist)\b/iu;

export function buildExtractionMessages(input: {
  transcript: string;
  language: LanguageCode;
  knownPeople?: KnownPerson[];
  today: string;
}): { role: "system" | "user"; content: string }[] {
  const system = [
    'You keep family memories for "Call Maa", an app for someone who lives away from their mother ("Maa").',
    "The user records or uploads a short recap of what the family told them. Extract only what they said.",
    "",
    "Return three lists: people, events and followUps.",
    "",
    "Rules:",
    "- Use ONLY facts stated in the transcript. Never guess, never add outside knowledge, never give medical advice.",
    "- Every item needs a quote: a short, exact, word-for-word excerpt copied from the transcript in its original language and script. Never translate, shorten with ellipses across gaps, or paraphrase the quote.",
    "- Write relationship, type, dateText and question in simple English. Keep names exactly as said in the transcript, in their original script or spelling.",
    '- "people": only people with a name or nickname (for example "Mita di", "Dr. Sen"). Skip the user, "Maa" (or "মা", "माँ"), pronouns like "she" or "they", and unnamed roles, including role words in Indian languages like "ডাক্তার", "डॉक्टर", "doctor", "nurse", "didi" or "neighbour". Set relationship only when the transcript explicitly says it in words (for example "my neighbour", "Maa\'s doctor"); otherwise null. Never guess from an honorific like "di", "dada" or "kaka", from the name, or from what the person did. Going along to an appointment does not tell you the relationship: never write "companion", "attendant" or "associate"; leave relationship null unless the transcript states it. Do not list anyone already in Known people, unless the transcript explicitly says their relationship and Known people shows it is not known yet.',
    '- "events": concrete things that happened or are planned: doctor visits, tests, results, new medicines, falls or accidents, family functions, travel, payments. A symptom, pain or mood is not an event: it belongs in followUps. Someone going along is part of that same visit or test, never an event of its own, and only call something a doctor visit when the transcript mentions a doctor or clinic. type is a short label like "blood test", "doctor visit" or "new medicine". timing says when it happens compared with Today: "past" if it already happened, "today" if it is still to come later today, "future" if it is planned for a later day, "unclear" if the words do not say; judge it from the tense (for example "was", "went" or "হয়েছে" is past; "is on", "will" or "আছে" with a coming day is future). Resolve the day to date (YYYY-MM-DD): "today", "this morning", "this evening", "tonight" are Today; "yesterday" is the day before Today; "tomorrow" is the day after Today; a named day like "3 November" or "next Monday" gets the year that fits the sentence, so near the end of December a planned January date is in the next year. Only leave date null when the day is genuinely unclear (like "soon" or "next week" with no day). dateText is a short phrase for when, as the transcript says it (like "this morning", "last Friday" or "3 November"); otherwise null. When the transcript names the day, include those words in the quote. person is the person involved, using a known person\'s exact name or the name exactly as said in the transcript (for example "মা" in Bengali, "माँ" in Hindi, "Maa" in English). Never use a pronoun like "she" or "her" as person; use null instead.',
    '- "followUps": short, gentle questions worth asking on the next call, each based on something the transcript leaves open: a test result awaited, a symptom, a medicine just started, a plan. For something still to come, write the one question to ask after it has happened, naming it by its type, such as "How did the blood test go?". Only add one when the transcript gives a reason to ask. person is who it is about, using the same naming rule as events, or null.',
    "- If something is unclear or not mentioned, leave it out or use null. Empty lists are fine.",
    "- Do not repeat the same person, event or question.",
    "- Reply with compact JSON only: no extra blank lines, tabs, trailing commas or text outside the JSON.",
  ].join("\n");

  const known = (input.knownPeople ?? []).filter((person) => person.name.trim());
  const knownBlock =
    known.length === 0
      ? "Known people: none yet."
      : [
          "Known people (use these exact names in events and followUps; only add one to people if the transcript says their relationship in words and it is shown as not known yet; never guess):",
          ...known.map(
            (person) => `- ${person.name}${person.relationship ? ` (${person.relationship})` : " (relationship not known yet)"}`,
          ),
        ].join("\n");

  const user = [
    `Today in India: ${input.today} (${weekdayName(input.today)})`,
    `Transcript language: ${LANGUAGE_NAMES[input.language]}`,
    "",
    knownBlock,
    "",
    "<transcript>",
    input.transcript,
    "</transcript>",
    "",
    "Extract the memories as JSON.",
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/**
 * Checks a model reply against the transcript. Anything without a real source
 * quote is dropped so no fact can enter the app without words behind it. When
 * `today` is given, event dates are worked out from the spoken words; leave it
 * out when checking dates the user has already reviewed.
 */
export function validateExtraction(
  raw: unknown,
  transcript: string,
  knownPeople: KnownPerson[] = [],
  options: { conservativeRelationships?: boolean; today?: string } = {},
): ExtractionResult {
  const record = isRecord(raw) ? raw : {};
  const lists = {
    people: Array.isArray(record.people) ? record.people : [],
    events: Array.isArray(record.events) ? record.events : [],
    followUps: Array.isArray(record.followUps) ? record.followUps : [],
  };
  let dropped = 0;

  const known = new Map<string, KnownPerson>();
  for (const person of knownPeople) {
    const key = normalizeName(person.name);
    if (key) known.set(key, { name: person.name, relationship: person.relationship });
  }

  // The model sometimes switches scripts for the parent (for example writing
  // "মা" with an English transcript). Use whichever word for the parent the
  // transcript actually says.
  const parentWord = (() => {
    for (const name of PARENT_NAMES) {
      const found = findQuote(transcript, name);
      if (found) return found;
    }
    return null;
  })();

  // A person must be someone we already know or a name actually said in the
  // transcript. Otherwise drop the name instead of trusting the model.
  const canonicalPerson = (value: unknown): string | null => {
    const name = cleanText(value, LIMITS.name);
    if (!name) return null;
    const key = normalizeName(name);
    const alreadyKnown = known.get(key);
    if (alreadyKnown) return alreadyKnown.name;
    if (PARENT_NAMES.has(key)) return parentWord;
    if (PRONOUN_NAMES.has(key) || ROLE_NAMES.has(key)) return null;
    return findQuote(transcript, name);
  };

  const people: DraftPerson[] = [];
  const seenPeople = new Set<string>();
  for (const item of lists.people) {
    if (!isRecord(item)) {
      dropped++;
      continue;
    }
    const rawName = cleanText(item.name, LIMITS.name);
    const quote = findQuote(transcript, cleanText(item.quote, LIMITS.quote));
    // The parent is never added to the people list, even in another script.
    if (PARENT_NAMES.has(normalizeName(rawName))) continue;
    const groundedName = rawName ? findQuote(transcript, rawName) : null;
    if (!groundedName || !quote) {
      dropped++;
      continue;
    }
    const key = normalizeName(groundedName);
    // Pronouns and plain roles are never added to the people list either.
    if (NOT_A_PERSON.has(key)) continue;
    let relationship = cleanText(item.relationship, LIMITS.relationship) || null;
    if (relationship && options.conservativeRelationships) {
      if (VAGUE_RELATIONSHIP.test(relationship) || !RELATIONSHIP_WORD.test(relationship)) relationship = null;
    }
    const existingKnown = known.get(key);
    if (existingKnown) {
      // Only accept a known person again when it adds a missing relationship.
      if (existingKnown.relationship || !relationship || seenPeople.has(key)) continue;
      if (people.length >= LIMITS.people) {
        dropped++;
        continue;
      }
      people.push({ name: existingKnown.name, relationship, quote });
      seenPeople.add(key);
      known.set(key, { name: existingKnown.name, relationship });
      continue;
    }
    if (seenPeople.has(key)) continue;
    if (people.length >= LIMITS.people) {
      dropped++;
      continue;
    }
    people.push({ name: groundedName, relationship, quote });
    seenPeople.add(key);
    known.set(key, { name: groundedName, relationship });
  }

  const events: DraftEvent[] = [];
  const seenEvents = new Set<string>();
  for (const item of lists.events) {
    if (!isRecord(item)) {
      dropped++;
      continue;
    }
    const type = cleanText(item.type, LIMITS.type);
    // Going along to a visit is part of it, though the model sometimes lists it.
    if (/^(?:accompan|companion|symptom)/i.test(type)) continue;
    const quote = findQuote(transcript, cleanText(item.quote, LIMITS.quote));
    if (!type || !quote) {
      dropped++;
      continue;
    }
    if (events.length >= LIMITS.events) {
      dropped++;
      continue;
    }
    const saidWhen = cleanText(item.dateText, LIMITS.dateText) || null;
    // The model sometimes fills in "today" when nobody said a day.
    const dateText = options.today && saidWhen && saysRelativeDay(saidWhen) && !saysRelativeDay(transcript) ? null : saidWhen;
    const modelDate = isoDate(item.date);
    const cancelled = Boolean(options.today) && isCancelled(quote);
    // A cancelled test has no date to be reminded of.
    const date = cancelled ? null : options.today
      ? resolveEventDate({ quote, dateText, modelDate, timing: timingOf(item.timing), today: options.today })
      : modelDate;
    const person = canonicalPerson(item.person);
    const key = [type.toLowerCase(), date ?? "", (person ?? "").toLowerCase(), quote.toLowerCase()].join("|");
    if (seenEvents.has(key)) continue;
    seenEvents.add(key);
    events.push({ type: cancelled ? cancelledType(type) : type, date, dateText, person, quote });
  }

  const followUps: DraftFollowUp[] = [];
  const seenQuestions = new Set<string>();
  for (const item of lists.followUps) {
    if (!isRecord(item)) {
      dropped++;
      continue;
    }
    const question = cleanText(item.question, LIMITS.question);
    const quote = findQuote(transcript, cleanText(item.quote, LIMITS.quote));
    if (!question || !quote) {
      dropped++;
      continue;
    }
    if (followUps.length >= LIMITS.followUps) {
      dropped++;
      continue;
    }
    const key = question.toLowerCase();
    if (seenQuestions.has(key)) continue;
    seenQuestions.add(key);
    followUps.push({ question, person: canonicalPerson(item.person), quote });
  }

  return { people, events, followUps, dropped };
}

/** Parses the model's JSON text and validates it against the transcript. */
export function parseExtraction(
  content: string,
  transcript: string,
  knownPeople: KnownPerson[] = [],
  today?: string,
): ExtractionResult {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("The extraction reply was not valid JSON.");
  }
  return validateExtraction(parsed, transcript, knownPeople, { conservativeRelationships: true, today });
}
