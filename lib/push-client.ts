import { maaDied, splitPlans } from "./care.ts";
import type { LanguageCode } from "./languages";
import type { SavedMemory } from "./memory";
import type { PushTarget, ReminderRequest } from "./push";

const CALL_KEY = "call-maa:call-at";
const SYNC_KEY = "call-maa:push-synced";
const EVENT_HOUR = "19:00";
const SUBSCRIBE_WAIT_MS = 20_000;

export type PushSupport = "ready" | "add-to-home" | "unsupported";

export function pushSupport(): PushSupport {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ready";
  // iPhones and iPads only allow notifications once the app is on the Home Screen.
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple ? "add-to-home" : "unsupported";
}

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private mode may block storage; reminders are then saved again next time.
  }
};

export function readCallAt(): number | null {
  const at = Number(read(CALL_KEY));
  return at > Date.now() ? at : null;
}

export function storeCallAt(at: number | null): void {
  write(CALL_KEY, at === null ? null : String(at));
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ready") return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

const asTarget = (subscription: PushSubscription) => subscription.toJSON() as unknown as PushTarget;

export async function pushIsOn(): Promise<boolean> {
  return Notification.permission === "granted" && (await currentSubscription()) !== null;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

/** Asks permission and subscribes. Must be called from a tap. */
export async function turnOnPush(): Promise<void> {
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Notifications are blocked. Allow them in your browser settings, or use Add to calendar.");
  }
  const { publicKey } = await fetch("/api/push").then((response) => response.json()).catch(() => ({ publicKey: null }));
  if (!publicKey) throw new Error("Notifications aren't set up yet. Use Add to calendar for now.");
  // The browser asks its own push service here, which sometimes never answers.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(reject, SUBSCRIBE_WAIT_MS);
  });
  const subscribe = navigator.serviceWorker.ready.then((registration) =>
    registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }),
  );
  try {
    await Promise.race([subscribe, tooLong]);
  } catch {
    throw new Error("This browser couldn't turn on notifications just now. Try again in a minute, or use Add to calendar.");
  } finally {
    clearTimeout(timer);
  }
  write(SYNC_KEY, null);
}

export async function turnOffPush(): Promise<void> {
  await (await currentSubscription())?.unsubscribe();
  storeCallAt(null);
  write(SYNC_KEY, null);
  await fetch("/api/push", { method: "DELETE" });
}

/** 7 pm, where this phone is, on the day of each event still to come. */
export function eventReminders(memories: Pick<SavedMemory, "events" | "transcript" | "createdAt">[], now = Date.now()): ReminderRequest[] {
  return splitPlans(memories)
    .standing.flatMap((event) => {
      const at = event.date ? new Date(`${event.date}T${EVENT_HOUR}`).getTime() : 0;
      return at > now ? [{ eventId: event.id, at }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .slice(0, 11);
}

/** Tells the server what to send and when. Does nothing if nothing changed. */
export async function syncReminders(memories: SavedMemory[], language: LanguageCode): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription || Notification.permission !== "granted") return;
  const callAt = readCallAt();
  const reminders: ReminderRequest[] = maaDied(memories)
    ? []
    : [...(callAt ? [{ eventId: null, at: callAt }] : []), ...eventReminders(memories)];
  const body = JSON.stringify({ target: asTarget(subscription), language, reminders });
  if (read(SYNC_KEY) === body) return;
  const response = await fetch("/api/push", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body,
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.error ?? "The reminders couldn't be saved. Try again.");
  }
  write(SYNC_KEY, body);
}

export async function sendTestPush(language: LanguageCode): Promise<void> {
  const subscription = await currentSubscription();
  const response = subscription
    ? await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: asTarget(subscription), language }),
      })
    : null;
  if (!response?.ok) throw new Error("A test notification couldn't be sent. Turn notifications off and on again.");
}
