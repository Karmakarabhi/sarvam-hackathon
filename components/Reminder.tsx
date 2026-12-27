"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LanguageCode } from "@/lib/languages";

const REMINDER_KEY = "call-maa:reminder";
const DEFAULT_TIME = "19:00";

type StoredReminder = {
  at: number;
  time: string;
  memoryId: string;
  language: LanguageCode;
};

function nextOccurrence(time: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  const next = new Date();
  next.setHours(hours, minutes, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

function formatWhen(at: number): string {
  return new Date(at).toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function icsDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function readReminder(): StoredReminder | null {
  try {
    const raw = window.localStorage.getItem(REMINDER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredReminder>;
    if (
      typeof parsed.at !== "number" ||
      typeof parsed.time !== "string" ||
      typeof parsed.memoryId !== "string" ||
      typeof parsed.language !== "string"
    ) {
      return null;
    }
    return parsed as StoredReminder;
  } catch {
    return null;
  }
}

function writeReminder(value: StoredReminder | null): void {
  try {
    if (value) window.localStorage.setItem(REMINDER_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(REMINDER_KEY);
  } catch {
    // Private mode may block storage; the in-page reminder still works.
  }
}

export function Reminder({ memoryId, language }: { memoryId: string; language: LanguageCode }) {
  const [time, setTime] = useState(DEFAULT_TIME);
  const [status, setStatus] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showNotification = useCallback(async () => {
    const options: NotificationOptions = {
      body: "Your briefing for Maa is ready. Tap to listen.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "call-maa-reminder",
      data: { url: "/?play=latest" },
    };
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration) {
          await registration.showNotification("Call Maa", options);
          return;
        }
      }
      if ("Notification" in window && Notification.permission === "granted") {
        const notification = new Notification("Call Maa", options);
        notification.onclick = () => {
          window.focus();
          window.location.href = "/?play=latest";
        };
      }
    } catch {
      // Notifications blocked or unsupported; the status still tells the user.
    }
  }, []);

  const schedule = useCallback(
    (reminder: StoredReminder) => {
      clearTimer();
      const delay = reminder.at - Date.now();
      if (delay <= 0 || delay > 2_147_483_000) return;
      timerRef.current = setTimeout(() => {
        void showNotification();
        writeReminder(null);
        if (mountedRef.current) setStatus("Reminder time — tap Remind me now to hear your briefing.");
      }, delay);
    },
    [clearTimer, showNotification],
  );

  useEffect(() => {
    mountedRef.current = true;
    const stored = readReminder();
    if (stored) {
      if (stored.at > Date.now()) {
        setTime(stored.time);
        schedule(stored);
        setStatus(`Reminder set for ${formatWhen(stored.at)} on this device.`);
      } else {
        writeReminder(null);
      }
    }
    return () => {
      mountedRef.current = false;
      clearTimer();
    };
  }, [clearTimer, schedule]);

  async function setReminder() {
    const at = nextOccurrence(time);
    if (!at) {
      setStatus("Choose a reminder time first.");
      return;
    }
    if (!("Notification" in window)) {
      setStatus("This browser doesn't support notifications — use Add to calendar instead.");
      return;
    }
    let permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = "denied";
      }
    }
    if (permission !== "granted") {
      setStatus("Notifications are blocked. Allow them in your browser settings, or use Add to calendar.");
      return;
    }
    const reminder: StoredReminder = { at, time, memoryId, language };
    writeReminder(reminder);
    schedule(reminder);
    setStatus(
      `Reminder set for ${formatWhen(at)}. Keep Call Maa open in a tab to get the notification, or use Add to calendar.`,
    );
  }

  function addToCalendar() {
    const at = nextOccurrence(time);
    if (!at) {
      setStatus("Choose a reminder time first.");
      return;
    }
    const start = new Date(at);
    const end = new Date(at + 15 * 60 * 1000);
    const base = window.location.origin;
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Call Maa//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:call-maa-${at}@callmaa`,
      `DTSTAMP:${icsDate(new Date())}`,
      `DTSTART:${icsDate(start)}`,
      `DTEND:${icsDate(end)}`,
      "SUMMARY:Call Maa - hear your briefing before calling",
      `DESCRIPTION:Open Call Maa and tap Remind me now, then call Maa: ${base}/?play=latest`,
      `URL:${base}/?play=latest`,
      "BEGIN:VALARM",
      "TRIGGER:-PT10M",
      "ACTION:DISPLAY",
      "DESCRIPTION:Call Maa briefing",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ];
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "call-maa-reminder.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus("Calendar reminder downloaded. Open it to add the reminder to your calendar.");
  }

  return (
    <div className="reminder">
      <div className="reminder-row">
        <label className="field reminder-field">
          <span>Call reminder</span>
          <input
            type="time"
            value={time}
            aria-label="Reminder time"
            onChange={(event) => {
              setTime(event.target.value);
              setStatus("");
            }}
          />
        </label>
        <button type="button" className="plain" onClick={() => void setReminder()}>
          Set reminder
        </button>
        <button type="button" className="plain" onClick={addToCalendar}>
          Add to calendar
        </button>
      </div>
      {status && (
        <p className="field-hint" role="status">
          {status}
        </p>
      )}
    </div>
  );
}
