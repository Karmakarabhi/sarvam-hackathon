import { isLanguageCode, type LanguageCode } from "./languages";
import type { BriefingSummary } from "./memory";

const LANGUAGE_KEY = "call-maa:briefing-language";
const PHONE_KEY = "call-maa:maa-phone";

export type BriefingResult = {
  briefing: BriefingSummary;
  voiceError?: string;
};

const inProgress = new Map<string, Promise<BriefingResult>>();

/**
 * Asks the server to prepare (or reuse) the spoken briefing for a memory. The
 * card and the voice screen may both ask at once, so they share one request.
 */
export function prepareBriefing(memoryId: string, language: LanguageCode): Promise<BriefingResult> {
  const key = `${memoryId}:${language}`;
  const running = inProgress.get(key);
  if (running) return running;
  const request = requestBriefing(memoryId, language).finally(() => {
    if (inProgress.get(key) === request) inProgress.delete(key);
  });
  inProgress.set(key, request);
  return request;
}

/** After a change, the next request must not get the briefing already being written. */
export function forgetBriefing(memoryId: string): void {
  for (const key of inProgress.keys()) if (key.startsWith(`${memoryId}:`)) inProgress.delete(key);
}

async function requestBriefing(memoryId: string, language: LanguageCode): Promise<BriefingResult> {
  const response = await fetch(`/api/memories/${encodeURIComponent(memoryId)}/briefing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language }),
  }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.briefing) {
    throw new Error(
      typeof body?.error === "string" ? body.error : "This briefing couldn't be prepared. Try again.",
    );
  }
  return {
    briefing: body.briefing as BriefingSummary,
    voiceError: typeof body.voiceError === "string" ? body.voiceError : undefined,
  };
}

export function briefingAudioUrl(memoryId: string, language: LanguageCode): string {
  return `/api/memories/${encodeURIComponent(memoryId)}/briefing?language=${encodeURIComponent(language)}`;
}

export function readBriefingLanguage(): LanguageCode | null {
  try {
    const value = window.localStorage.getItem(LANGUAGE_KEY);
    return isLanguageCode(value) ? value : null;
  } catch {
    return null;
  }
}

export function storeBriefingLanguage(language: LanguageCode): void {
  try {
    window.localStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    // Private mode may block storage; the choice still works for this visit.
  }
}

export function readPhone(): string {
  try {
    return window.localStorage.getItem(PHONE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function storePhone(value: string): void {
  try {
    window.localStorage.setItem(PHONE_KEY, value);
  } catch {
    // Private mode may block storage; calling still works for this visit.
  }
}

/** Keeps digits and an optional leading +, dropping spaces and punctuation. */
export function sanitizePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  return (value.trim().startsWith("+") ? "+" : "") + digits;
}

export function isValidPhone(value: string): boolean {
  return /^\+?\d{10,15}$/.test(sanitizePhone(value));
}

export function telHref(value: string): string {
  return `tel:${sanitizePhone(value)}`;
}
