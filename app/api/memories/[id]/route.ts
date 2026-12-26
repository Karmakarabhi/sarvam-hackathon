import { updateMemoryStore } from "@/lib/server-store";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!id) return Response.json({ error: "No memory was named." }, { status: 400 });

  try {
    const deleted = await updateMemoryStore((store) => store.deleteMemory(id), (result) => result);
    if (!deleted) return Response.json({ error: "That memory was already deleted." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Could not delete memory", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "This memory couldn't be deleted. Try again." }, { status: 500 });
  }
}
