import { maaDied, recentDeath, soundsUrgent } from "./care.ts";
import { addDays, readableDate, saysRelativeDay, soundsAhead } from "./dates.ts";
import type { LanguageCode } from "./languages";
import { todayInIndia, type BriefingSummary, type SavedMemory } from "./memory.ts";

export const MAX_BRIEFING_CHARS = 500;

export type BriefingTone = "neutral" | "happy";
export type EarlierFollowUp = { question: string; person: string | null };

function questionKey(question: string): string {
  return question.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * A saved briefing needs writing again if it says "today" or "yesterday" on a
 * later day, or if something it spoke of as coming up has now happened. After
 * six days, "Friday" or "last Friday" no longer says which one, either.
 */
export function isBriefingStale(
  briefing: Pick<BriefingSummary, "text" | "createdAt">,
  events: Array<Pick<SavedMemory["events"][number], "date">>,
  today: string,
): boolean {
  const written = todayInIndia(new Date(briefing.createdAt));
  if (written >= today) return false;
  return (
    addDays(written, 6) <= today ||
    saysRelativeDay(briefing.text) ||
    events.some((event) => event.date !== null && event.date >= written && event.date < today)
  );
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
  { name: string; rule: string; script: RegExp; otherScripts: RegExp }
> = {
  "bn-IN": {
    name: "Bengali (বাংলা)",
    rule: "Write in Bengali script, including the names in the memory (মা for the parent); never write a word in Devanagari. Common English words such as test, report or medicine may stay in Latin script. Write dates in words, such as 3 November (not 3/11).",
    // Bengali letters and their vowel signs only; the shared danda (।) is not Bengali script.
    script: /[\u0980-\u09B9\u09BC-\u09DF\u09F0\u09F1]/,
    otherScripts: /[\u0900-\u0963\u0966-\u097F]/,
  },
  "hi-IN": {
    name: "Hindi (हिन्दी)",
    rule: "Write in Devanagari script, including the names in the memory (माँ for the parent); never write a word in Bengali script, even if the memory is in Bengali. Common English words such as test, report or medicine may stay in Latin script. Write dates in words, such as 3 November (not 3/11).",
    // Devanagari letters and vowel signs only; U+0964 danda is punctuation.
    script: /[\u0900-\u0963\u0966-\u097F]/,
    otherScripts: /[\u0980-\u09B9\u09BC-\u09DF\u09F0\u09F1]/,
  },
  "en-IN": {
    name: "Indian English",
    rule: "Write in simple Indian English, using names naturally as they appear in the memory, in Latin script. Write dates in words, such as 3 November (not 3/11).",
    script: /[A-Za-z]/,
    otherScripts: /[\u0900-\u0963\u0966-\u09B9\u09BC-\u09DF\u09F0\u09F1]/,
  },
};

export function briefingLanguageRule(language: LanguageCode): string {
  return TARGET_LANGUAGES[language].rule;
}

/** Worked out here because the model often gets "has this happened yet?" wrong. */
function eventStatus(date: string, today: string): string {
  if (date < today) return "already happened, so do not call it planned";
  return date > today ? "still to come" : "on the day of this briefing";
}

type Question = { question: string; quote: string; sessionId?: string };
type Event = SavedMemory["events"][number];

const names = (followUp: Question, event: Event) =>
  followUp.question.toLowerCase().includes(event.type.toLowerCase());
const isAbout = (followUp: Question, event: Event) => names(followUp, event) || event.quote === followUp.quote;

const HOW_DID_IT_GO = /^how (?:did|was)\b|কেমন (?:হলো|হল|গেল)|कैसा रहा|कैसी रही/iu;

/** Without a date, the words themselves say whether it is still to come. */
export const isStillAhead = (event: Event, today: string): boolean =>
  event.date !== null ? event.date > today : soundsAhead(`${event.dateText ?? ""} ${event.quote}`);

/** "How did the blood test go?" has to wait until the test has happened. */
export function tooEarlyToAsk(followUp: Question, events: Event[], today: string): boolean {
  const about = events.filter((event) => isAbout(followUp, event));
  const own = about.filter((event) => event.sessionId === followUp.sessionId || followUp.sessionId === undefined);
  // One quote can hold several things, so the one named in the question counts.
  const named = own.filter((event) => names(followUp, event));
  if (own.length > 0) return (named.length > 0 ? named : own).some((event) => isStillAhead(event, today));
  // Another recap's test only matters if this question never had its own.
  return HOW_DID_IT_GO.test(followUp.question) && about.some((event) => event.date !== null && event.date > today);
}

/** The same question makes no sense once its own plan was cancelled or moved. */
export function planIsGone(followUp: Question, dropped: Event[]): boolean {
  return dropped.some((event) => event.date !== null && event.sessionId === followUp.sessionId && isAbout(followUp, event));
}

export function eventLine(event: SavedMemory["events"][number], today: string): string {
  const meta = [
    event.type,
    event.dateText ? `when: ${event.dateText}` : "",
    event.date ? `date: ${event.date} (${readableDate(event.date)})` : "",
    event.date ? `status: ${eventStatus(event.date, today)}` : "",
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
  memory: Pick<SavedMemory, "transcript" | "language" | "events" | "followUps"> & { createdAt?: string };
  briefingLanguage: LanguageCode;
  today: string;
  earlierFollowUps?: EarlierFollowUp[];
}): { role: "system" | "user"; content: string }[] {
  const target = TARGET_LANGUAGES[input.briefingLanguage];
  const currentQuestions = new Set(input.memory.followUps.map((followUp) => questionKey(followUp.question)));
  const askable = input.memory.followUps.filter((item) => item.status === "open" && !tooEarlyToAsk(item, input.memory.events, input.today));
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
    `- The recording may be played on a later day, so never use words such as today, tonight, this morning, yesterday or tomorrow in any language. Name the day instead, such as "on ${readableDate(input.today).replace(/ \d{4}$/, "")}", using the event dates given; if there is no date, leave the day out.`,
    "- Follow each event's status. If it already happened, say it was due on that day and suggest asking how it went; do not say it is planned. If it is still to come, speak of it as planned, and suggest asking how it went only after that day, for example \"after Tuesday, ask how it went\".",
    `- ${target.rule}`,
    "- Use plain text only: no markdown, lists, links, emoji, quotation marks or voice tags/markup.",
  ];
  const recap = { transcript: input.memory.transcript, createdAt: input.memory.createdAt ?? new Date().toISOString() };
  if (maaDied([recap])) {
    rules.push(
      "- Maa has died. Say gently that you are sorry. Nobody can call or ask her anything now, so never suggest that. Suggest talking to someone close, or sharing a memory of her with the family. The tone is neutral.",
    );
  } else if (recentDeath([recap], input.today)) {
    rules.push(
      "- Someone has died; the memory says who. Say gently that you are sorry for their loss. Suggest asking how Maa is coping, and then mostly listening. No light topics, and the tone is neutral.",
    );
  } else if (soundsUrgent(input.memory.transcript)) {
    rules.push(
      "- This recap has a sign that can be an emergency. The first sentence must name it and say to call home about it straight away, and to get her to a doctor or hospital if it is still happening. Leave small things out.",
    );
  }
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
    `Today in India: ${input.today} (${readableDate(input.today)})`,
    ...(memory.createdAt
      ? [`Recap recorded on: ${readableDate(todayInIndia(new Date(memory.createdAt)))} (words like "today" in it mean that day)`]
      : []),
    `Briefing language: ${target.name}`,
    "",
    "<memory>",
    "Transcript:",
    memory.transcript,
    "",
    "Events:",
    ...(memory.events.length > 0 ? memory.events.map((event) => eventLine(event, input.today)) : ["- none"]),
    "",
    "Follow-ups:",
    ...(askable.length > 0 ? askable.map(followUpLine) : ["- none"]),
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
  // A stray word in another Indian script would be read out wrongly.
  if (TARGET_LANGUAGES[language].otherScripts.test(words)) {
    throw new Error("The briefing mixed in another script.");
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
