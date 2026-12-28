"use client";

import { useState } from "react";
import { askTime, downloadCalendarFile } from "@/lib/calendar";
import { readableDate } from "@/lib/dates";
import type { SavedEvent } from "@/lib/memory";

/** Puts "ask Maa how it went" in the phone's calendar, on the event's own day. */
export function AskReminder({ event }: { event: SavedEvent }) {
  const [note, setNote] = useState("");

  function add() {
    if (!event.date) return;
    const start = askTime(event.date);
    const link = `${window.location.origin}/?talk=latest`;
    downloadCalendarFile(
      {
        uid: `ask-${event.id}`,
        start,
        minutes: 15,
        title: `Call Maa: ask about ${event.type}`,
        description: `${event.type}, ${readableDate(event.date)}. From your recap: "${event.quote}"\nHear your briefing first: ${link}`,
        url: link,
        alertBefore: 0,
      },
      "ask-maa.ics",
    );
    setNote(`Open the downloaded file to add it to your calendar for ${readableDate(start.slice(0, 10))}, 7 pm.`);
  }

  return (
    <div className="ask-reminder">
      <button type="button" className="plain" aria-label={`Remind me to ask about ${event.type}`} onClick={add}>
        Remind me to ask
      </button>
      {note && (
        <p className="field-hint" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
