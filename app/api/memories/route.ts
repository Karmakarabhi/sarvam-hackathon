import { isLanguageCode } from "@/lib/languages";
import { LIMITS, validateExtraction } from "@/lib/memory";
import { readMemoryStore, updateMemoryStore } from "@/lib/server-store";

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function GET() {
  try {
    const { memories, people } = await readMemoryStore((store) => ({
      memories: store.listMemories(),
      people: store.listPeople(),
    }));
    return Response.json({ memories, people }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not read memories", error instanceof Error ? error.message : "unknown");
    return fail("Saved memories couldn't be opened. Try again.", 500);
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : "";
  const language = body?.language;
  if (!transcript) return fail("There is no transcript to save.", 400);
  if (transcript.length > LIMITS.transcript) return fail("That transcript is too long to save.", 400);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  try {
    const result = await updateMemoryStore((store) => {
      const known = store.listPeople().map(({ name, relationship }) => ({ name, relationship }));
      // Check edits again on the server: every item still needs its source words.
      const checked = validateExtraction(body, transcript, known);
      const memory = store.saveMemory({
        transcript,
        language,
        people: checked.people,
        events: checked.events,
        followUps: checked.followUps,
      });
      return { memory, people: store.listPeople(), dropped: checked.dropped };
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    console.error("Could not save memory", error instanceof Error ? error.message : "unknown");
    return fail("This memory couldn't be saved. Try again.", 500);
  }
}
