import { findAnswered } from "@/lib/answered";
import { isLanguageCode } from "@/lib/languages";
import { LIMITS, validateExtraction } from "@/lib/memory";
import { readMemoryStore, updateMemoryStore } from "@/lib/server-store";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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

  const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : undefined;
  // The made-up sample must never answer a real question about Maa.
  const sample = body.sample === true;

  try {
    const open = await readMemoryStore((store) =>
      store
        .listMemories()
        // Sent again after a lost reply, a recap must not answer its own questions.
        .filter((memory) => memory.id !== id)
        .flatMap((memory) => memory.followUps)
        .filter((followUp) => followUp.status === "open"),
    );
    const answeredIds = sample
      ? []
      : await findAnswered({ transcript, open, apiKey: process.env.SARVAM_API_KEY });
    const result = await updateMemoryStore((store) => {
      const known = store.listPeople().map(({ name, relationship }) => ({ name, relationship }));
      // Check edits again on the server: every item still needs its source words.
      const checked = validateExtraction(body, transcript, known);
      const recap = { transcript, language, events: checked.events, followUps: checked.followUps };
      // Already there means the first reply was lost on the way, so don't add it twice.
      const memory =
        (id ? store.updateMemory(id, recap) : null) ?? store.saveMemory({ id, ...recap, people: checked.people });
      const answered = open.filter(({ id }) => answeredIds.includes(id) && store.setFollowUpStatus(id, "done"));
      return { memory, people: store.listPeople(), dropped: checked.dropped, answered };
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    console.error("Could not save memory", error instanceof Error ? error.message : "unknown");
    return fail("This memory couldn't be saved. Try again.", 500);
  }
}
