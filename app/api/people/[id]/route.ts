import { LIMITS } from "@/lib/memory";
import { updateMemoryStore } from "@/lib/server-store";

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!id) return fail("No person was named.", 400);

  const body = await request.json().catch(() => null);
  const raw = body?.relationship;
  if (raw !== null && typeof raw !== "string") return fail("Tell us who this is in words.", 400);

  const relationship = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (Array.from(relationship).length > LIMITS.relationship) {
    return fail("That relationship is too long.", 400);
  }

  try {
    const person = await updateMemoryStore(
      (store) => store.setPersonRelationship(id, relationship || null),
      (result) => result !== null,
    );
    if (!person) return fail("That person no longer exists.", 404);
    return Response.json({ person });
  } catch (error) {
    console.error("Could not update person", error instanceof Error ? error.message : "unknown");
    return fail("This person couldn't be updated. Try again.", 500);
  }
}

/** Removes a name, such as a misheard one. Already gone counts as done. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    await updateMemoryStore((store) => store.deletePerson(id), Boolean);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Could not remove person", error instanceof Error ? error.message : "unknown");
    return fail("This person couldn't be removed. Try again.", 500);
  }
}
