import { updateMemoryStore } from "@/lib/server-store";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Marks a question as answered, or opens it again. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const status = body?.status;
  if (status !== "open" && status !== "done") return fail("Choose open or answered.", 400);
  try {
    const found = await updateMemoryStore((store) => store.setFollowUpStatus(id, status), Boolean);
    return found ? Response.json({ id, status }) : fail("That question no longer exists.", 404);
  } catch (error) {
    console.error("Could not update question", error instanceof Error ? error.message : "unknown");
    return fail("This question couldn't be updated. Try again.", 500);
  }
}
