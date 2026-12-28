import { isLanguageCode } from "@/lib/languages";
import { isBriefingStale, planIsGone, tooEarlyToAsk } from "@/lib/briefing";
import { splitPlans } from "@/lib/care";
import { todayInIndia, type BriefingSummary, type SavedMemory } from "@/lib/memory";
import { writeBriefingScript } from "@/lib/briefing-server";
import { audioResponse } from "@/lib/range";
import { readMemoryStore, updateMemoryStore } from "@/lib/server-store";
import type { MemoryStore } from "@/lib/store";
import { BriefingVoiceError, synthesizeBriefing } from "@/lib/speech";

export const maxDuration = 300;

const fail = (error: string, status: number) => Response.json({ error }, { status });
const CHANGED = "This memory was just changed. Try again for its new briefing.";
const VOICE_ERROR = "The voice couldn't be prepared right now. Try again.";

/** Everything a briefing is written from. */
const contentOf = (memory: SavedMemory) =>
  JSON.stringify([
    memory.transcript,
    memory.events.map(({ type, date, dateText, person, quote }) => [type, date, dateText, person, quote]),
    memory.followUps.map(({ question, status, person }) => [question, status, person]),
  ]);

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const language = new URL(request.url).searchParams.get("language");
  if (!id) return fail("No memory was named.", 400);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  try {
    const clip = await readMemoryStore((store) => store.getBriefingAudio(id, language));
    if (!clip) return fail("No voice briefing has been prepared yet.", 404);
    return audioResponse(new Uint8Array(clip.audio), clip.mimeType, request.headers.get("range"));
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
      const all = store.listMemories();
      const plans = splitPlans(all);
      const today = todayInIndia();
      const earlierFollowUps = all
        .filter((item) => item.id !== id)
        .flatMap((item) => item.followUps)
        .filter((followUp) => followUp.status === "open" && !tooEarlyToAsk(followUp, plans.standing, today) && !planIsGone(followUp, plans.dropped))
        .map(({ question, person }) => ({ question, person }));
      return {
        found: true as const,
        memory,
        existing: memory.briefings.find((briefing) => briefing.language === language) ?? null,
        earlierFollowUps,
      };
    });
    if (!state.found) return fail("That memory no longer exists.", 404);

    // Writing and voicing take seconds. If the memory was edited meanwhile, the
    // result is thrown away: it would speak of the old date.
    const content = contentOf(state.memory);
    const saveIfUnchanged = <T,>(save: (store: MemoryStore) => T | null) =>
      updateMemoryStore(
        (store) => {
          const now = store.getMemory(id);
          return now && contentOf(now) === content ? save(store) : null;
        },
        (result) => result !== null,
      );

    const stale =
      state.existing !== null && isBriefingStale(state.existing, state.memory.events, todayInIndia());
    if (state.existing?.hasAudio && !stale) {
      return Response.json({ briefing: state.existing });
    }

    if (state.existing?.hasAudio && stale) {
      // Replace the old clip only once a complete new one is ready, so there is
      // always something to play even if Sarvam can't be reached.
      try {
        const text = await writeBriefingScript({
          memory: state.memory,
          language,
          apiKey: process.env.SARVAM_API_KEY ?? "",
          earlierFollowUps: state.earlierFollowUps,
        });
        const audio = await synthesizeBriefing({ text, language });
        const refreshed = await saveIfUnchanged((store) => {
          store.saveBriefingScript(id, { language, text });
          return store.saveBriefingAudio(id, language, audio);
        });
        if (!refreshed) return fail(CHANGED, 409);
        return Response.json({ briefing: refreshed });
      } catch (error) {
        console.error("Could not refresh briefing", error instanceof Error ? error.message : "unknown");
        return Response.json({ briefing: state.existing });
      }
    }

    let briefing: BriefingSummary | null = stale ? null : state.existing;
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
        briefing = await saveIfUnchanged((store) => store.saveBriefingScript(id, { language, text }));
        if (!briefing) return fail(CHANGED, 409);
      } catch (error) {
        console.error("Could not save briefing script", error instanceof Error ? error.message : "unknown");
        return fail("This briefing couldn't be saved. Try again.", 500);
      }
    }

    const { text } = briefing;
    let audio: { audio: Uint8Array; mimeType: string };
    try {
      audio = await synthesizeBriefing({ text, language });
    } catch (error) {
      console.error(
        "Could not prepare briefing voice",
        error instanceof BriefingVoiceError ? error.message : "unknown",
      );
      return Response.json({ briefing, voiceError: VOICE_ERROR });
    }

    try {
      const saved = await saveIfUnchanged((store) => {
        const current = store.getMemory(id)?.briefings.find((item) => item.language === language);
        return current?.text === text ? store.saveBriefingAudio(id, language, audio) : null;
      });
      if (!saved) return fail(CHANGED, 409);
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
