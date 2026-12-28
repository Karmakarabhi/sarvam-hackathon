"use client";

import { useEffect, useState } from "react";
import { downloadCalendarFile } from "@/lib/calendar";
import type { LanguageCode } from "@/lib/languages";
import type { SavedMemory } from "@/lib/memory";
import {
  pushIsOn,
  pushSupport,
  readCallAt,
  sendTestPush,
  storeCallAt,
  syncReminders,
  turnOffPush,
  turnOnPush,
  type PushSupport,
} from "@/lib/push-client";

const DEFAULT_TIME = "19:00";

function nextOccurrence(time: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(time)) return null;
  const [hours, minutes] = time.split(":").map(Number);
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

export function Reminder({ memories, language }: { memories: SavedMemory[]; language: LanguageCode }) {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState(DEFAULT_TIME);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const current = pushSupport();
    setSupport(current);
    if (current !== "ready") return;
    void pushIsOn().then((value) => {
      setOn(value);
      const callAt = readCallAt();
      if (value && callAt) setStatus(`Next call reminder: ${formatWhen(callAt)}.`);
    });
  }, []);

  // Keeps what is waiting in step with saved, edited and deleted memories.
  useEffect(() => {
    if (!on) return;
    syncReminders(memories, language).catch(() => {
      // Tried again the next time the app opens or a memory changes.
    });
  }, [on, memories, language]);

  async function attempt(work: () => Promise<string>) {
    setBusy(true);
    setStatus("One moment\u2026");
    try {
      setStatus(await work());
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    if (support === "add-to-home") {
      throw new Error("On iPhone, notifications only work from the Home Screen: tap Share, then Add to Home Screen. It starts empty there, because memories saved in Safari stay in Safari.");
    }
    if (support !== "ready") throw new Error("This browser doesn't support notifications. Use Add to calendar instead.");
    await turnOnPush();
    await syncReminders(memories, language);
    setOn(true);
  }

  const turnOn = () =>
    attempt(async () => {
      await enable();
      return "Notifications are on. You can close Call Maa now.";
    });

  const turnOff = () =>
    attempt(async () => {
      await turnOffPush();
      setOn(false);
      return "Notifications are off.";
    });

  const test = () =>
    attempt(async () => {
      await sendTestPush(language);
      return "Close Call Maa or lock your phone. A notification will arrive in about 10 seconds.";
    });

  const setReminder = () =>
    attempt(async () => {
      const at = nextOccurrence(time);
      if (!at) throw new Error("Choose a reminder time first.");
      if (!on) await enable();
      storeCallAt(at);
      await syncReminders(memories, language);
      return `You'll get a notification around ${formatWhen(at)}, even if Call Maa is closed.`;
    });

  function addToCalendar() {
    const at = nextOccurrence(time);
    if (!at) {
      setStatus("Choose a reminder time first.");
      return;
    }
    const link = `${window.location.origin}/?talk=latest`;
    downloadCalendarFile(
      {
        uid: `call-maa-${at}`,
        start: new Date(at),
        minutes: 15,
        title: "Call Maa - hear your briefing before calling",
        description: `Open Call Maa to hear what to ask, then call Maa: ${link}`,
        url: link,
        alertBefore: 10,
      },
      "call-maa-reminder.ics",
    );
    setStatus("Calendar reminder downloaded. Open it to add the reminder to your calendar.");
  }

  return (
    <div className="reminder">
      <div className="notify">
        <p>
          {on
            ? "Notifications are on. On the day of each event, around 7 pm, Call Maa will tell you what to ask."
            : "Get a notification on the day of each event, even when Call Maa is closed. Tap it to hear what to ask."}
        </p>
        <div className="reminder-row">
          {on ? (
            <>
              <button type="button" className="plain" disabled={busy} onClick={() => void test()}>
                Send a test
              </button>
              <button type="button" className="plain" disabled={busy} onClick={() => void turnOff()}>
                Turn off
              </button>
            </>
          ) : (
            <button type="button" className="plain" disabled={busy || support === null} onClick={() => void turnOn()}>
              Turn on notifications
            </button>
          )}
        </div>
      </div>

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
        <button type="button" className="plain" disabled={busy || support === null} onClick={() => void setReminder()}>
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
