import { after } from "next/server";
import { isLanguageCode } from "@/lib/languages";
import { todayInIndia } from "@/lib/memory";
import { buildReminders, cleanTarget } from "@/lib/push";
import { pushKeys, sendPush } from "@/lib/push-server";
import { readMemoryStore } from "@/lib/server-store";

export const maxDuration = 30;

const WAIT_MS = 10_000;

/** Sends one real notification ten seconds later, so the app can be closed first. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const target = cleanTarget(body?.target);
  if (!pushKeys() || !target || !isLanguageCode(body?.language)) {
    return Response.json({ error: "A test notification couldn't be sent. Try again." }, { status: 400 });
  }
  const now = Date.now();
  const memories = await readMemoryStore((store) => store.listMemories());
  const newest = memories[0];
  const today = todayInIndia();
  const event = newest?.events.find((item) => item.date !== null && item.date >= today) ?? newest?.events[0];
  const [test] = buildReminders({
    requests: [{ eventId: event?.id ?? null, at: now + WAIT_MS }],
    memories,
    language: body.language,
    target,
    now,
  });
  if (!test) return Response.json({ error: "Save a memory first." }, { status: 409 });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    await sendPush(test.reminder);
  });
  return Response.json({ sending: true });
}
