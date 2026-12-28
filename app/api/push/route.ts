import { isLanguageCode } from "@/lib/languages";
import { buildReminders, cleanTarget } from "@/lib/push";
import { pushKeys } from "@/lib/push-server";
import { replaceReminders } from "@/lib/push-store";
import { currentVisitorKey, readMemoryStore } from "@/lib/server-store";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** The public half of the notification key, or null if they aren't set up. */
export async function GET() {
  return Response.json({ publicKey: pushKeys()?.publicKey ?? null }, { headers: { "Cache-Control": "no-store" } });
}

/** Replaces this browser's waiting notifications. */
export async function PUT(request: Request) {
  const body = await request.json().catch(() => null);
  const target = cleanTarget(body?.target);
  if (!pushKeys()) return fail("Notifications aren't set up on this server.", 503);
  if (!target) return fail("This browser's notification address wasn't accepted.", 400);
  if (!isLanguageCode(body?.language)) return fail("Choose Bengali, Hindi or English.", 400);
  const owner = await currentVisitorKey();
  if (!owner) return fail("Save a memory first, then turn on notifications.", 409);
  try {
    const memories = await readMemoryStore((store) => store.listMemories());
    const reminders = buildReminders({
      requests: body.reminders,
      memories,
      language: body.language,
      target,
      now: Date.now(),
    });
    await replaceReminders(owner, reminders);
    return Response.json({ waiting: reminders.length });
  } catch (error) {
    console.error("Could not save notifications", error instanceof Error ? error.message : "unknown");
    return fail("The reminders couldn't be saved. Try again.", 500);
  }
}

/** Forgets everything waiting for this browser. */
export async function DELETE() {
  const owner = await currentVisitorKey();
  try {
    if (owner) await replaceReminders(owner, []);
    return Response.json({ waiting: 0 });
  } catch {
    return fail("The reminders couldn't be removed. Try again.", 500);
  }
}
