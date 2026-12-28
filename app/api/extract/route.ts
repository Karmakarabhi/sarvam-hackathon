import { isLanguageCode } from "@/lib/languages";
import {
  EXTRACTION_SCHEMA,
  LIMITS,
  buildExtractionMessages,
  parseExtraction,
  todayInIndia,
  type KnownPerson,
} from "@/lib/memory";
import { readMemoryStore } from "@/lib/server-store";

export const maxDuration = 60;

const SARVAM_CHAT_URL = "https://api.sarvam.ai/v2/chat/completions";
// Sarvam 105B's conversational variant keeps thinking off and handles Indic
// script inside strict JSON best. Even so, it sometimes loops on whitespace in
// Bengali replies, so an unusable reply is simply asked for again.
const MODEL = "sarvam-105b-conversations";
const ATTEMPTS = 3;
const MAX_TOKENS = 1200;

const fail = (error: string, status: number) => Response.json({ error }, { status });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(request: Request) {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    return fail("The Sarvam API key is missing. Add SARVAM_API_KEY to .env.local and restart the app.", 500);
  }

  const body = await request.json().catch(() => null);
  const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : "";
  const language = body?.language;
  if (!transcript) return fail("Record a recap or choose an audio file first.", 400);
  if (transcript.length > LIMITS.transcript) return fail("That recap is too long to read at once. Try a shorter clip.", 400);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  let known: KnownPerson[];
  try {
    known = (await readMemoryStore((store) => store.listPeople())).map(({ name, relationship }) => ({
      name,
      relationship,
    }));
  } catch (error) {
    console.error("Memory store unavailable", error instanceof Error ? error.message : "unknown");
    return fail("Saved people couldn't be opened. Check the server storage and try again.", 500);
  }

  const today = todayInIndia();
  const messages = buildExtractionMessages({ transcript, language, knownPeople: known, today });
  const payload = JSON.stringify({
    model: MODEL,
    messages,
    temperature: 0.1,
    max_tokens: MAX_TOKENS,
    response_format: {
      type: "json_schema",
      json_schema: { name: "family_memories", strict: true, schema: EXTRACTION_SCHEMA },
    },
  });

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(SARVAM_CHAT_URL, {
        method: "POST",
        headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      console.error("Sarvam memory extraction timed out", attempt);
      if (attempt < ATTEMPTS) continue;
      return fail("Sarvam didn't answer in time. Try again.", 504);
    }

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      // Log the code and request id only, never the audio or the transcript.
      console.error("Sarvam memory extraction failed", response.status, result?.error?.code, result?.error?.request_id);
      if (response.status === 403) return fail("Sarvam rejected the API key. Check SARVAM_API_KEY in .env.local.", 502);
      if (response.status === 402) return fail("Your Sarvam credits have run out.", 502);
      if (response.status === 429 || response.status === 503 || response.status === 502) {
        if (attempt < ATTEMPTS) {
          await sleep(400 * attempt);
          continue;
        }
        return fail("Sarvam is busy. Wait a few seconds and try again.", 503);
      }
      return fail("Sarvam couldn't read this recap. Try again.", 502);
    }

    const choice = result?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content === "string" && content.trim()) {
      try {
        return Response.json(parseExtraction(content, transcript, known, today));
      } catch (error) {
        console.error(
          "Sarvam memory extraction reply unusable",
          attempt,
          choice?.finish_reason,
          error instanceof Error ? error.message : "unknown",
        );
      }
    } else {
      console.error("Sarvam memory extraction returned no text", attempt, choice?.finish_reason);
    }
  }

  return fail("Sarvam couldn't read this recap. Try again.", 502);
}
