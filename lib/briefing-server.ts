import {
  BRIEFING_SCHEMA,
  buildBriefingMessages,
  parseBriefing,
  type EarlierFollowUp,
} from "./briefing.ts";
import { condolence } from "./care.ts";
import type { LanguageCode } from "./languages";
import { saysRelativeDay } from "./dates.ts";
import { todayInIndia, type SavedMemory } from "./memory.ts";

const SARVAM_CHAT_URL = "https://api.sarvam.ai/v2/chat/completions";
const MODEL = "sarvam-105b-conversations";
const ATTEMPTS = 3;
const MAX_TOKENS = 800;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class BriefingScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BriefingScriptError";
  }
}

type ChatReply = {
  choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }>;
  error?: { code?: string; request_id?: string };
};

/** Asks Sarvam 105B to write the briefing script and validates its reply. */
export async function writeBriefingScript(input: {
  memory: SavedMemory;
  language: LanguageCode;
  apiKey: string;
  today?: string;
  earlierFollowUps?: EarlierFollowUp[];
}): Promise<string> {
  const sorry = condolence([input.memory], "What should I ask?", input.language);
  if (sorry) return sorry;

  const messages = buildBriefingMessages({
    memory: input.memory,
    briefingLanguage: input.language,
    today: input.today ?? todayInIndia(),
    earlierFollowUps: input.earlierFollowUps,
  });
  const payload = JSON.stringify({
    model: MODEL,
    messages,
    temperature: 0.2,
    max_tokens: MAX_TOKENS,
    response_format: {
      type: "json_schema",
      json_schema: { name: "call_maa_briefing", strict: true, schema: BRIEFING_SCHEMA },
    },
  });

  // Kept in case every attempt says "today" or "yesterday"; such a briefing is
  // still right on the day it is written, and is refreshed after that.
  let usable: string | null = null;

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(SARVAM_CHAT_URL, {
        method: "POST",
        headers: { "api-subscription-key": input.apiKey, "Content-Type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      console.error("Sarvam briefing script timed out", attempt);
      if (attempt < ATTEMPTS) continue;
      break;
    }

    const result = (await response.json().catch(() => null)) as ChatReply | null;
    if (!response.ok) {
      // Log the code and request id only, never the transcript or script.
      console.error(
        "Sarvam briefing script failed",
        response.status,
        result?.error?.code,
        result?.error?.request_id,
      );
      if (
        (response.status === 429 || response.status === 503 || response.status === 502) &&
        attempt < ATTEMPTS
      ) {
        await sleep(400 * attempt);
        continue;
      }
      break;
    }

    const choice = result?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content === "string" && content.trim()) {
      try {
        const text = parseBriefing(content, input.language);
        if (!saysRelativeDay(text)) return text;
        usable ??= text;
        console.error("Sarvam briefing script used a relative day", attempt);
      } catch (error) {
        console.error(
          "Sarvam briefing script unusable",
          attempt,
          choice?.finish_reason,
          error instanceof Error ? error.message : "unknown",
        );
      }
    } else {
      console.error("Sarvam briefing script returned no text", attempt, choice?.finish_reason);
    }
  }

  if (usable) return usable;
  throw new BriefingScriptError("The briefing couldn't be written right now. Try again.");
}
