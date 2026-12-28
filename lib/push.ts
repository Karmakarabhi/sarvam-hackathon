import type { LanguageCode } from "./languages";
import type { SavedMemory } from "./memory";

/** What a browser hands over when someone allows notifications. */
export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };

/** One notification waiting to be sent. */
export type StoredReminder = { target: PushTarget; title: string; body: string; url: string };

export type ReminderRequest = { eventId: string | null; at: number };

const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];
const MAX_REMINDERS = 12;
const YEAR = 366 * 86_400_000;

/**
 * The server will send requests to this address, so only the browsers' own
 * push services are accepted.
 */
export function cleanTarget(value: unknown): PushTarget | null {
  const input = value as Partial<PushTarget> | null;
  const { p256dh, auth } = (input?.keys ?? {}) as Partial<PushTarget["keys"]>;
  if (typeof input?.endpoint !== "string" || input.endpoint.length > 1000) return null;
  if (typeof p256dh !== "string" || !/^[\w-]{80,100}={0,2}$/.test(p256dh)) return null;
  if (typeof auth !== "string" || !/^[\w-]{16,32}={0,2}$/.test(auth)) return null;
  let url: URL;
  try {
    url = new URL(input.endpoint);
  } catch {
    return null;
  }
  const safe = url.protocol === "https:" && !url.port && !url.username && !url.password;
  if (!safe || !PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  return { endpoint: url.href, keys: { p256dh, auth } };
}

const ASK: Record<LanguageCode, (type: string) => string> = {
  "bn-IN": (type) => `মাকে জিজ্ঞেস করুন: ${type}। শুনতে আর কথা বলতে ট্যাপ করুন।`,
  "hi-IN": (type) => `माँ से पूछें: ${type}। सुनने और बात करने के लिए टैप करें।`,
  "en-IN": (type) => `Ask Maa about the ${type}. Tap to hear it and talk.`,
};
const CALL: Record<LanguageCode, string> = {
  "bn-IN": "মাকে ফোন করার সময় হলো। কী জিজ্ঞেস করবেন, শুনতে ট্যাপ করুন।",
  "hi-IN": "माँ को फ़ोन करने का समय है। क्या पूछना है, सुनने के लिए टैप करें।",
  "en-IN": "Time to call Maa. Tap to hear what to ask.",
};

/**
 * Turns the times a browser asked for into notifications. The words always
 * come from the saved memories, never from the request.
 */
export function buildReminders(input: {
  requests: unknown;
  memories: SavedMemory[];
  language: LanguageCode;
  target: PushTarget;
  now: number;
}): Array<{ id: string; at: number; reminder: StoredReminder }> {
  const { memories, language, target, now } = input;
  const requests = Array.isArray(input.requests) ? input.requests.slice(0, MAX_REMINDERS) : [];
  const seen = new Set<string>();
  return requests.flatMap((raw: Partial<ReminderRequest> | null) => {
    const at = raw?.at;
    if (typeof at !== "number" || !Number.isFinite(at) || at <= now || at > now + YEAR) return [];
    const memory = raw?.eventId
      ? memories.find((item) => item.events.some((event) => event.id === raw.eventId))
      : memories[0];
    const event = memory?.events.find((item) => item.id === raw?.eventId);
    const id = event?.id ?? "call";
    if (!memory || (raw?.eventId && !event) || seen.has(id)) return [];
    seen.add(id);
    return [
      {
        id,
        at,
        reminder: {
          target,
          title: "Call Maa",
          body: event ? ASK[language](event.type) : CALL[language],
          url: `/?talk=${encodeURIComponent(memory.id)}`,
        },
      },
    ];
  });
}

/**
 * The due minute is in the name, so finding what is due needs one listing. The
 * version changes with the content, so an unchanged reminder is never uploaded
 * again: uploads and listings are limited on Vercel's free plan.
 */
export function reminderName(owner: string, at: number, id: string, version: string): string {
  return `${String(Math.floor(at / 60_000)).padStart(10, "0")}_${owner}_${id}_${version}.json`;
}

export function readReminderName(name: string): { at: number; owner: string; id: string } | null {
  const match = /^(\d{10})_([a-z0-9]+)_([\w-]+)_[a-f0-9]+\.json$/.exec(name);
  return match ? { at: Number(match[1]) * 60_000, owner: match[2], id: match[3] } : null;
}
