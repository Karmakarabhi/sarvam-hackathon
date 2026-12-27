import type { LanguageCode } from "./languages";
import type { SavedMemory } from "./memory";

export const MAX_BRIEFING_CHARS = 500;

export type BriefingTone = "neutral" | "happy";
export type EarlierFollowUp = { question: string; person: string | null };

function questionKey(question: string): string {
  return question.replace(/\s+/g, " ").trim().toLowerCase();
}

/** JSON schema sent to Sarvam 105B for the spoken briefing script. */
export const BRIEFING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["briefing", "tone"],
  properties: {
    briefing: { type: "string" },
    tone: { type: "string", enum: ["neutral", "happy"] },
  },
} as const;

// The only tag the app ever adds is <happy>, from the model's "tone" field.
const ALLOWED_TAG_TOKENS = new Set<string>(["<happy>"]);

// Any HTML/SSML-like or square-bracket tag. Allowed tags are kept in the
// script; everything else is removed so the voice never reads markup aloud.
const TAG_PATTERN = /<[^>\s][^>]*>|\[[A-Za-z][^\]]*\]/g;

const TARGET_LANGUAGES: Record<
  LanguageCode,
  { name: string; rule: string; script: RegExp }
> = {
  "bn-IN": {
    name: "Bengali (বাংলা)",
    rule: "Write in Bengali script, including names (for example, মা for the parent and ডাক্তার সেন when the memory names Doctor Sen); common English words such as test, report or medicine may stay in Latin script. Write dates in words, such as 3 November (not 3/11).",
    // Bengali letters and their vowel signs only; the shared danda (।) is not Bengali script.
    script: /[\u0980-\u09B9\u09BC-\u09DF\u09F0\u09F1]/,
  },
  "hi-IN": {
    name: "Hindi (हिन्दी)",
    rule: "Write in Devanagari script, including names (for example, माँ for the parent and डॉक्टर सेन when the memory names Doctor Sen); common English words such as test, report or medicine may stay in Latin script. Write dates in words, such as 3 November (not 3/11).",
    // Devanagari letters and vowel signs only; U+0964 danda is punctuation.
    script: /[\u0900-\u0963\u0966-\u097F]/,
  },
  "en-IN": {
    name: "Indian English",
    rule: "Write in simple Indian English, using names naturally as they appear in the memory (for example, Mom or Doctor Sen). Write dates in words, such as 3 November (not 3/11).",
    script: /[A-Za-z]/,
  },
};

function eventLine(event: SavedMemory["events"][number]): string {
  const meta = [
    event.type,
    event.dateText ? `when: ${event.dateText}` : "",
    event.date ? `date: ${event.date}` : "",
    event.person ? `person: ${event.person}` : "",
    `quote: "${event.quote}"`,
  ].filter(Boolean);
  return `- ${meta.join(" | ")}`;
}

function followUpLine(followUp: SavedMemory["followUps"][number]): string {
  const meta = [
    followUp.question,
    followUp.person ? `person: ${followUp.person}` : "",
    `quote: "${followUp.quote}"`,
  ].filter(Boolean);
  return `- ${meta.join(" | ")}`;
}

export function buildBriefingMessages(input: {
  memory: Pick<SavedMemory, "transcript" | "language" | "events" | "followUps">;
  briefingLanguage: LanguageCode;
  today: string;
  earlierFollowUps?: EarlierFollowUp[];
}): { role: "system" | "user"; content: string }[] {
  const target = TARGET_LANGUAGES[input.briefingLanguage];
  const currentQuestions = new Set(input.memory.followUps.map((followUp) => questionKey(followUp.question)));
  const earlier = (input.earlierFollowUps ?? [])
    .filter((followUp) => followUp.question.trim() && !currentQuestions.has(questionKey(followUp.question)))
    .slice(0, 5);

  const rules = [
    'You write the voice briefing for "Call Maa", an app for someone who lives away from their mother ("Maa").',
    "The user has saved a recap of what the family told them. Write a short spoken briefing to listen to just before calling Maa.",
    "",
    "Rules:",
    "- Use ONLY facts stated in the saved memory below (transcript, events, follow-ups). Never invent names, dates, tests, medicines, diagnoses or plans. Never give medical advice.",
    "- Write 2 to 3 short sentences, about 15 to 20 seconds when read aloud. Keep the whole reply, including any tags, within 500 characters.",
    "- Mention at most three things, most important first: what happened or is planned, then what is worth asking on the next call.",
    "- Sound like a caring friend: warm, calm and gentle. If something is unclear or unconfirmed, suggest asking Maa or the doctor. Never guess.",
    `- ${target.rule}`,
    "- Use plain text only: no markdown, lists, links, emoji, quotation marks or voice tags/markup.",
  ];
  if (earlier.length > 0) {
    rules.push(
      "- Earlier open questions may be listed. If one still fits naturally and there is room, carry at most one of them into the briefing as something worth asking; never repeat a question that is already covered by this memory.",
    );
  }
  rules.push(
    '- Reply with compact JSON only: {"briefing": "...", "tone": "neutral"}. "tone" is "happy" only when the saved memory clearly has good news (such as a test report being normal, or someone feeling better), and "neutral" otherwise. Use "neutral" for health updates, tests, medicines, symptoms, plans and unclear news, so health updates stay calm.',
  );
  const system = rules.join("\n");

  const memory = input.memory;
  const user = [
    `Today in India: ${input.today}`,
    `Briefing language: ${target.name}`,
    "",
    "<memory>",
    "Transcript:",
    memory.transcript,
    "",
    "Events:",
    ...(memory.events.length > 0 ? memory.events.map(eventLine) : ["- none"]),
    "",
    "Follow-ups:",
    ...(memory.followUps.length > 0 ? memory.followUps.map(followUpLine) : ["- none"]),
    "</memory>",
    ...(earlier.length > 0
      ? [
          "",
          "Still open from earlier recaps (carry at most one if it fits):",
          ...earlier.map(
            (followUp) => `- ${followUp.question}${followUp.person ? ` (about ${followUp.person})` : ""}`,
          ),
        ]
      : []),
    "",
    `Write the briefing in ${target.name} as JSON.`,
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Removes all performance tags so the public fallback never reads one aloud. */
export function stripBriefingTags(text: string): string {
  return text
    .replace(TAG_PATTERN, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?।;:])/g, "$1")
    .trim();
}

function tidy(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/(<[a-z]+>)\s+/g, "$1")
    .replace(/\s+([.,!?।;:])/g, "$1")
    .trim();
}

function limitToChars(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= MAX_BRIEFING_CHARS) return text;

  const cut = chars.slice(0, MAX_BRIEFING_CHARS).join("");
  // Prefer the last complete sentence inside the limit.
  const sentence = cut.match(/^(.*[.!?।])(?:\s|$)/su)?.[1] ?? "";
  let limited = sentence;
  if (!limited) {
    const lastSpace = cut.lastIndexOf(" ");
    limited = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
  }
  return tidy(limited.replace(/(?:\s*(?:<[^>]+>|\[[A-Z]+\]))+\s*$/g, ""));
}

/**
 * Cleans a script and checks it is usable: real words, allowed tags only,
 * written in the target script, and within the TTS character limit.
 */
export function validateBriefingText(raw: string, language: LanguageCode): string {
  if (typeof raw !== "string") throw new Error("The briefing was empty.");

  const withoutBadTags = raw.replace(TAG_PATTERN, (token) => (ALLOWED_TAG_TOKENS.has(token) ? token : ""));
  const limited = limitToChars(tidy(withoutBadTags));
  if (!limited) throw new Error("The briefing was empty.");

  const words = stripBriefingTags(limited);
  if (!/\p{L}/u.test(words)) throw new Error("The briefing has no words.");
  if (!TARGET_LANGUAGES[language].script.test(words)) {
    throw new Error("The briefing was not written in the chosen language.");
  }
  if (Array.from(limited).length > MAX_BRIEFING_CHARS) {
    throw new Error("The briefing is too long.");
  }
  return limited;
}

/**
 * Parses Sarvam 105B's JSON reply and validates the script inside it. The app
 * adds the single optional <happy> tag itself, only when the model marks the
 * news as clearly good; any tags the model wrote are stripped first.
 */
export function parseBriefing(content: string, language: LanguageCode): string {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("The briefing reply was not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("The briefing reply was not a JSON object.");
  }
  const record = parsed as { briefing?: unknown; tone?: unknown };
  if (typeof record.briefing !== "string") throw new Error("The briefing reply had no briefing text.");
  const tone: BriefingTone = record.tone === "happy" ? "happy" : "neutral";
  const plain = stripBriefingTags(record.briefing);
  return validateBriefingText(tone === "happy" ? `<happy>${plain}` : plain, language);
}
