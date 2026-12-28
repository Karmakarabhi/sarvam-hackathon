import { createHash, timingSafeEqual } from "node:crypto";
import { sendPush } from "@/lib/push-server";
import { dueReminders, readReminder, removeReminders } from "@/lib/push-store";

export const maxDuration = 60;

const HOUR = 60 * 60_000;
const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Vercel calls this once an hour, 7 am to 10 pm in India (see vercel.json). Anything due in the next
 * half hour goes out now, so a reminder is never a full hour late.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const now = Date.now();
  const counts = { sent: 0, gone: 0, failed: 0 };
  for (const { name, at } of await dueReminders(now + HOUR / 2)) {
    const reminder = await readReminder(name);
    const result = reminder ? await sendPush(reminder) : "gone";
    counts[result]++;
    // A failed one is tried again next hour, but not after it has gone stale.
    if (result !== "failed" || now - at > 6 * HOUR) await removeReminders([name]);
  }
  return Response.json(counts);
}
