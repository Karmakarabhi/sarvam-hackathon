import { LIMITS, validateExtraction } from "@/lib/memory";
import { cancelReminders } from "@/lib/push-store";
import { currentVisitorKey, readMemoryStore, updateMemoryStore } from "@/lib/server-store";

const fail = (error: string, status: number) => Response.json({ error }, { status });

function carryFields(item: unknown, source: { quote: string } | undefined, fields: string[]) {
  if (!source || typeof item !== "object" || item === null) return null;
  const record = item as Record<string, unknown>;
  const carried: Record<string, unknown> = { quote: source.quote };
  for (const field of fields) carried[field] = record[field];
  return carried;
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!id) return fail("No memory was named.", 400);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("Send the memory changes as JSON.", 400);

  try {
    const state = await readMemoryStore((store) => {
      const memory = store.getMemory(id);
      if (!memory) return null;
      return {
        memory,
        knownPeople: store.listPeople().map(({ name, relationship }) => ({ name, relationship })),
      };
    });
    if (!state) return fail("That memory no longer exists.", 404);
    const existing = state.memory;

    const transcript = typeof body.transcript === "string" ? body.transcript.trim() : existing.transcript;
    if (!transcript) return fail("There is no transcript to save.", 400);
    if (transcript.length > LIMITS.transcript) return fail("That transcript is too long to save.", 400);

    if (body.events !== undefined && !Array.isArray(body.events)) {
      return fail("Events need to be a list.", 400);
    }
    if (body.followUps !== undefined && !Array.isArray(body.followUps)) {
      return fail("Questions need to be a list.", 400);
    }

    const eventSources = new Map(existing.events.map((event) => [event.id, event]));
    const rawEvents =
      body.events === undefined
        ? existing.events.map((event) => ({
            type: event.type,
            date: event.date,
            dateText: event.dateText,
            person: event.person,
            quote: event.quote,
          }))
        : (body.events as unknown[])
            .map((item) => {
              const source = typeof (item as { id?: unknown })?.id === "string"
                ? eventSources.get((item as { id: string }).id)
                : undefined;
              return carryFields(item, source, ["type", "date", "dateText", "person"]);
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);

    const followUpSources = new Map(existing.followUps.map((followUp) => [followUp.id, followUp]));
    const rawFollowUps =
      body.followUps === undefined
        ? existing.followUps.map((followUp) => ({
            question: followUp.question,
            person: followUp.person,
            quote: followUp.quote,
          }))
        : (body.followUps as unknown[])
            .map((item) => {
              const source = typeof (item as { id?: unknown })?.id === "string"
                ? followUpSources.get((item as { id: string }).id)
                : undefined;
              return carryFields(item, source, ["question", "person"]);
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);

    // Re-check every kept point against the (possibly edited) transcript, so
    // an edit can never leave a saved item without its source words.
    const checked = validateExtraction(
      { people: [], events: rawEvents, followUps: rawFollowUps },
      transcript,
      state.knownPeople,
      { conservativeRelationships: true },
    );

    const saved = await updateMemoryStore(
      (store) =>
        store.updateMemory(id, {
          transcript,
          language: existing.language,
          events: checked.events,
          followUps: checked.followUps,
        }),
      (result) => result !== null,
    );
    if (!saved) return fail("That memory no longer exists.", 404);
    return Response.json({ memory: saved, dropped: checked.dropped });
  } catch (error) {
    console.error("Could not update memory", error instanceof Error ? error.message : "unknown");
    return fail("This memory couldn't be updated. Try again.", 500);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!id) return Response.json({ error: "No memory was named." }, { status: 400 });

  try {
    let removed: { eventIds: string[]; nothingLeft: boolean } | null = null;
    const deleted = await updateMemoryStore(
      (store) => {
        const events = store.listMemories().find((memory) => memory.id === id)?.events ?? [];
        // Gone on a second try means the first one worked after all.
        if (!store.deleteMemory(id)) return removed;
        return (removed = { eventIds: events.map((event) => event.id), nothingLeft: store.listMemories().length === 0 });
      },
      (result) => result !== null,
    );
    if (!deleted) return Response.json({ error: "That memory was already deleted." }, { status: 404 });
    try {
      const owner = await currentVisitorKey();
      if (owner) await cancelReminders(owner, deleted.eventIds, deleted.nothingLeft);
    } catch (error) {
      // The memory is gone either way, and the app cancels again when it next syncs.
      console.error("Could not cancel reminders", error instanceof Error ? error.message : "unknown");
    }
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Could not delete memory", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "This memory couldn't be deleted. Try again." }, { status: 500 });
  }
}
