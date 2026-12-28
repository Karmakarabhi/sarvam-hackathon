import { sendNotification } from "web-push";
import type { StoredReminder } from "./push";

/** Null unless notifications can really be sent, so the app never promises one. */
export function pushKeys(): { publicKey: string; privateKey: string } | null {
  if (process.env.VERCEL === "1" && !process.env.CRON_SECRET) return null;
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  return publicKey && privateKey ? { publicKey, privateKey } : null;
}

/** "gone" means the person turned notifications off or removed the app. */
export async function sendPush(reminder: StoredReminder): Promise<"sent" | "gone" | "failed"> {
  const keys = pushKeys();
  if (!keys) return "failed";
  try {
    await sendNotification(
      reminder.target,
      JSON.stringify({ title: reminder.title, body: reminder.body, url: reminder.url }),
      {
        vapidDetails: { subject: "https://callmaa.karmakarabhi.in", ...keys },
        TTL: 6 * 60 * 60,
        urgency: "high",
        timeout: 10_000,
      },
    );
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    // The status only: the address and the words are private.
    console.error("Could not send a notification", status ?? "no reply");
    return "failed";
  }
}
