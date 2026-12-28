import { readableDate } from "./dates.ts";
import type { LanguageCode } from "./languages.ts";
import type { ExtractionResult } from "./memory.ts";

/**
 * Reads a photo of an appointment slip, prescription or invitation. Only what
 * helps someone ask about it is requested: no results, diagnoses or doses.
 */
export const SLIP_SCHEMA = {
  type: "object",
  properties: {
    what: {
      type: "string",
      description:
        "The test, visit or occasion this paper is about, in a few words, such as 'Blood test' or 'Wedding of Riya'. Not a diagnosis, result or medicine dose",
    },
    date: {
      type: "string",
      description:
        "The day the appointment, next visit or occasion happens, as YYYY-MM-DD. Indian papers write the day first. Not the date the paper was printed or written. Leave empty if there is none",
    },
    time: { type: "string", description: "The time of the appointment or occasion, as printed" },
    place: { type: "string", description: "The clinic, hospital, hall or other place, with its town" },
    doctor: { type: "string", description: "The doctor to be seen, if one is named" },
    bring: { type: "string", description: "What to do before going or what to bring, in one short sentence" },
  },
} as const;

type SlipResult = { result?: unknown; annotations?: unknown };

const SURE_ENOUGH = 0.6;
const INTRO: Record<LanguageCode, string> = {
  "bn-IN": "মায়ের কাগজে লেখা আছে",
  "hi-IN": "माँ के कागज़ पर लिखा है",
  "en-IN": "Maa's paper says",
};
const REMEMBER: Record<LanguageCode, string> = {
  "bn-IN": "মনে রাখতে হবে",
  "hi-IN": "याद रखना है",
  "en-IN": "To remember",
};

/** Asked once the day has come; until then the paper itself says what to bring. */
const HOW_WAS_IT: Record<LanguageCode, (what: string) => string> = {
  "bn-IN": (what) => `${what} কেমন হলো?`,
  "hi-IN": (what) => `${what} कैसा रहा?`,
  "en-IN": (what) => `How did it go: ${what}?`,
};

export type Slip = { text: string; draft: ExtractionResult };

/**
 * One plain recap the user can check and fix, with the event and question
 * already filled in, or null if the paper names nothing.
 */
export function readSlipFields(data: SlipResult | null, language: LanguageCode): Slip | null {
  const values = (data?.result ?? {}) as Record<string, unknown>;
  const notes = (data?.annotations ?? {}) as Record<string, { confidence?: unknown } | undefined>;
  const read = (field: string, longest = 120) => {
    const value = values[field];
    const confidence = notes[field]?.confidence;
    if (typeof value !== "string") return "";
    if (typeof confidence === "number" && confidence < SURE_ENOUGH) return "";
    return value.replace(/\s+/g, " ").trim().slice(0, longest).replace(/[.।]+$/, "");
  };

  const rawDate = read("date");
  const real =
    /^\d{4}-\d{2}-\d{2}$/.test(rawDate) &&
    !Number.isNaN(Date.parse(`${rawDate}T00:00:00Z`)) &&
    new Date(`${rawDate}T00:00:00Z`).toISOString().startsWith(rawDate);
  const what = read("what", 80);
  if (!what) return null;

  const stop = language === "en-IN" ? "." : "।";
  const doctor = read("doctor");
  const when = [real ? readableDate(rawDate) : "", read("time", 40)].filter(Boolean).join(", ");
  const details = [what, when, read("place"), doctor].filter(Boolean).join(", ");
  const bring = read("bring", 160);
  return {
    text: `${INTRO[language]}: ${details}${stop}${bring ? ` ${REMEMBER[language]}: ${bring}${stop}` : ""}`,
    draft: {
      people: [],
      events: [{ type: what, date: real ? rawDate : null, dateText: when || null, person: null, quote: details }],
      // Without a day, nobody can tell when it is time to ask how it went.
      followUps: real ? [{ question: HOW_WAS_IT[language](what), person: null, quote: details }] : [],
      dropped: 0,
    },
  };
}
