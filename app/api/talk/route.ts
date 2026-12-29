import { MAX_BRIEFING_CHARS } from "@/lib/briefing";
import { condolence, soundsUrgent, URGENT_HELP, urgentRecap } from "@/lib/care";
import { cityNotes, cleanPlace } from "@/lib/city";
import { isLanguageCode } from "@/lib/languages";
import { todayInIndia } from "@/lib/memory";
import { readMemoryStore } from "@/lib/server-store";
import { synthesizeBriefing } from "@/lib/speech";
import { buildTalkMessages, cleanQuestion, cleanTurns, parseTalk, TALK_SCHEMA } from "@/lib/talk";

export const maxDuration = 120;

const SARVAM_CHAT_URL = "https://api.sarvam.ai/v2/chat/completions";
const ATTEMPTS = 3;

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Answers one spoken question from this visitor's own memories, in voice. */
export async function POST(request: Request) {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) return fail("The Sarvam API key is missing. Add SARVAM_API_KEY to .env.local and restart the app.", 500);
  const body = await request.json().catch(() => null);
  const language = body?.language;
  const question = cleanQuestion(body?.question);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);
  if (!question) return fail("No question was heard. Try again.", 400);

  const place = cleanPlace(body?.place);
  let saved;
  let city;
  try {
    [saved, city] = await Promise.all([
      readMemoryStore((store) => ({ memories: store.listMemories(), people: store.listPeople() })),
      place ? cityNotes(place) : [],
    ]);
  } catch (error) {
    console.error("Could not read memories", error instanceof Error ? error.message : "unknown");
    return fail("Saved memories couldn't be opened. Try again.", 500);
  }

  // Possible emergencies, and Maa's own death, get fixed words instead of the model's.
  const asksForHelp = soundsUrgent(question);
  const turns = cleanTurns(body?.turns);
  const urgentFirst = asksForHelp || (turns.length === 0 && urgentRecap(saved.memories, todayInIndia()) !== null);

  const payload = JSON.stringify({
    model: "sarvam-105b-conversations",
    messages: buildTalkMessages({ ...saved, city, question, turns, language, today: todayInIndia() }),
    temperature: 0.3,
    max_tokens: 600,
    response_format: { type: "json_schema", json_schema: { name: "call_maa_answer", strict: true, schema: TALK_SCHEMA } },
  });

  let answer = asksForHelp ? URGENT_HELP[language] : condolence(saved.memories, question, language);
  for (let attempt = 1; attempt <= ATTEMPTS && !answer; attempt++) {
    try {
      const response = await fetch(SARVAM_CHAT_URL, {
        method: "POST",
        headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(10_000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        // Log the code and request id only, never the question or the answer.
        console.error("Sarvam answer failed", response.status, result?.error?.code, result?.error?.request_id);
        if (![429, 502, 503].includes(response.status)) break;
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
        continue;
      }
      answer = parseTalk(String(result?.choices?.[0]?.message?.content ?? ""), language);
    } catch (error) {
      console.error("Sarvam answer unusable", attempt, error instanceof Error ? error.name : "unknown");
    }
  }
  if (urgentFirst && !asksForHelp) {
    const both = `${URGENT_HELP[language]} ${answer}`.trim();
    answer = both.length <= MAX_BRIEFING_CHARS ? both : URGENT_HELP[language];
  }
  if (!answer) return fail("Call Maa couldn't answer just now. Try again.", 502);

  try {
    const { audio, mimeType } = await synthesizeBriefing({ text: answer, language, primaryTimeoutMs: 12_000 });
    return Response.json({ answer, urgent: urgentFirst, audio: `data:${mimeType};base64,${Buffer.from(audio).toString("base64")}` });
  } catch {
    // The words are still useful on screen if the voice fails.
    return Response.json({ answer, urgent: urgentFirst, audio: null });
  }
}
