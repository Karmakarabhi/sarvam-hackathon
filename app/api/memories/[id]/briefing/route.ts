import { isLanguageCode, type LanguageCode } from "@/lib/languages";
import type { BriefingSummary } from "@/lib/memory";
import { writeBriefingScript } from "@/lib/briefing-server";
import { readMemoryStore, updateMemoryStore } from "@/lib/server-store";
import { BriefingVoiceError, synthesizeBriefing } from "@/lib/speech";

export const maxDuration = 300;

const fail = (error: string, status: number) => Response.json({ error }, { status });
const VOICE_ERROR = "The voice couldn't be prepared right now. Try again.";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const language = new URL(request.url).searchParams.get("language");
  if (!id) return fail("No memory was named.", 400);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  try {
    const clip = await readMemoryStore((store) => store.getBriefingAudio(id, language));
    if (!clip) return fail("No voice briefing has been prepared yet.", 404);
    const bytes = new Uint8Array(clip.audio);
    return new Response(bytes.buffer, {
      headers: {
        "Content-Type": clip.mimeType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Could not load briefing audio", error instanceof Error ? error.message : "unknown");
    return fail("This voice briefing couldn't be loaded. Try again.", 500);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const language = body?.language;
  if (!id) return fail("No memory was named.", 400);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  try {
    const state = await readMemoryStore((store) => {
      const memory = store.getMemory(id);
      if (!memory) return { found: false as const };
      const earlierFollowUps = store
        .listMemories()
        .filter((item) => item.id !== id)
        .flatMap((item) => item.followUps)
        .filter((followUp) => followUp.status === "open")
        .map(({ question, person }) => ({ question, person }));
      return {
        found: true as const,
        memory,
        existing: memory.briefings.find((briefing) => briefing.language === language) ?? null,
        earlierFollowUps,
      };
    });
    if (!state.found) return fail("That memory no longer exists.", 404);

    if (state.existing?.hasAudio) {
      return Response.json({ briefing: state.existing });
    }

    let briefing: BriefingSummary | null = state.existing;
    if (!briefing) {
      const apiKey = process.env.SARVAM_API_KEY;
      if (!apiKey) {
        return fail(
          "The Sarvam API key is missing. Add SARVAM_API_KEY to .env.local and restart the app.",
          500,
        );
      }
      let text: string;
      try {
        text = await writeBriefingScript({
          memory: state.memory,
          language,
          apiKey,
          earlierFollowUps: state.earlierFollowUps,
        });
      } catch (error) {
        console.error("Could not write briefing script", error instanceof Error ? error.message : "unknown");
        return fail("The briefing couldn't be written right now. Try again.", 502);
      }
      try {
        briefing = await updateMemoryStore((store) => store.saveBriefingScript(id, { language, text }));
      } catch (error) {
        console.error("Could not save briefing script", error instanceof Error ? error.message : "unknown");
        return fail("This briefing couldn't be saved. Try again.", 500);
      }
    }

    let audio: { audio: Uint8Array; mimeType: string };
    try {
      audio = await synthesizeBriefing({ text: briefing.text, language });
    } catch (error) {
      console.error(
        "Could not prepare briefing voice",
        error instanceof BriefingVoiceError ? error.message : "unknown",
      );
      return Response.json({ briefing, voiceError: VOICE_ERROR });
    }

    try {
      const saved = await updateMemoryStore((store) =>
        store.saveBriefingAudio(id, language as LanguageCode, audio),
      );
      return Response.json({ briefing: saved });
    } catch (error) {
      console.error("Could not save briefing voice", error instanceof Error ? error.message : "unknown");
      return fail("This briefing voice couldn't be saved. Try again.", 500);
    }
  } catch (error) {
    console.error("Could not prepare briefing", error instanceof Error ? error.message : "unknown");
    return fail("This briefing couldn't be prepared. Try again.", 500);
  }
}
