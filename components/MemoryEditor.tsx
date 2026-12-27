"use client";

import { useState } from "react";
import { LIMITS, type SavedMemory } from "@/lib/memory";
import { updateMemoryById, type MemoryUpdateResult } from "@/lib/memory-client";

type EventDraft = {
  id: string;
  type: string;
  date: string;
  dateText: string;
  person: string;
  quote: string;
};

type FollowUpDraft = {
  id: string;
  question: string;
  person: string;
  quote: string;
};

function SourceQuote({ quote }: { quote: string }) {
  return (
    <blockquote className="quote">
      <span className="quote-label">From the transcript</span>
      &ldquo;{quote}&rdquo;
    </blockquote>
  );
}

export function MemoryEditor({
  memory,
  onCancel,
  onSaved,
}: {
  memory: SavedMemory;
  onCancel: () => void;
  onSaved: (result: MemoryUpdateResult) => void;
}) {
  const [transcript, setTranscript] = useState(memory.transcript);
  const [events, setEvents] = useState<EventDraft[]>(() =>
    memory.events.map((event) => ({
      id: event.id,
      type: event.type,
      date: event.date ?? "",
      dateText: event.dateText ?? "",
      person: event.person ?? "",
      quote: event.quote,
    })),
  );
  const [followUps, setFollowUps] = useState<FollowUpDraft[]>(() =>
    memory.followUps.map((followUp) => ({
      id: followUp.id,
      question: followUp.question,
      person: followUp.person ?? "",
      quote: followUp.quote,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function replaceEvent(index: number, patch: Partial<EventDraft>) {
    setEvents((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function replaceFollowUp(index: number, patch: Partial<FollowUpDraft>) {
    setFollowUps((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  async function save() {
    if (!transcript.trim()) {
      setError("The transcript can't be empty. Delete this memory instead if you don't want it.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await updateMemoryById(memory.id, {
        transcript: transcript.trim(),
        events: events
          .map((event) => ({
            id: event.id,
            type: event.type.trim(),
            date: event.date || null,
            dateText: event.dateText.trim() || null,
            person: event.person.trim() || null,
          }))
          .filter((event) => event.type),
        followUps: followUps
          .map((followUp) => ({
            id: followUp.id,
            question: followUp.question.trim(),
            person: followUp.person.trim() || null,
          }))
          .filter((followUp) => followUp.question),
      });
      onSaved(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This memory couldn't be updated. Try again.");
      setSaving(false);
    }
  }

  return (
    <div className="memory-editor">
      <label className="field">
        <span>Transcript</span>
        <textarea
          className="transcript-input"
          lang={memory.language}
          aria-label="Saved transcript"
          value={transcript}
          maxLength={LIMITS.transcript}
          spellCheck={false}
          onChange={(event) => setTranscript(event.target.value)}
        />
      </label>

      {events.length > 0 && (
        <fieldset className="review-group">
          <legend>Events</legend>
          {events.map((event, index) => (
            <article className="item" key={event.id}>
              <div className="fields">
                <label className="field">
                  <span>What happened</span>
                  <input
                    value={event.type}
                    maxLength={LIMITS.type}
                    onChange={(input) => replaceEvent(index, { type: input.target.value })}
                  />
                </label>
                <label className="field field-date">
                  <span>Date</span>
                  <input
                    type="date"
                    value={event.date}
                    onChange={(input) => replaceEvent(index, { date: input.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Date in words</span>
                  <input
                    value={event.dateText}
                    maxLength={LIMITS.dateText}
                    placeholder="e.g. 3 November, tomorrow"
                    onChange={(input) => replaceEvent(index, { dateText: input.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Person</span>
                  <input
                    value={event.person}
                    maxLength={LIMITS.name}
                    placeholder="Who it is about"
                    onChange={(input) => replaceEvent(index, { person: input.target.value })}
                  />
                </label>
              </div>
              <SourceQuote quote={event.quote} />
              <button
                type="button"
                className="plain remove"
                aria-label={`Remove event ${event.type || "untitled"}`}
                onClick={() => setEvents((current) => current.filter((_, i) => i !== index))}
              >
                Remove event
              </button>
            </article>
          ))}
        </fieldset>
      )}

      {followUps.length > 0 && (
        <fieldset className="review-group">
          <legend>Questions for your next call</legend>
          {followUps.map((followUp, index) => (
            <article className="item" key={followUp.id}>
              <div className="fields">
                <label className="field field-wide">
                  <span>Question</span>
                  <input
                    value={followUp.question}
                    maxLength={LIMITS.question}
                    onChange={(input) => replaceFollowUp(index, { question: input.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Person</span>
                  <input
                    value={followUp.person}
                    maxLength={LIMITS.name}
                    placeholder="Who it is about"
                    onChange={(input) => replaceFollowUp(index, { person: input.target.value })}
                  />
                </label>
              </div>
              <SourceQuote quote={followUp.quote} />
              <button
                type="button"
                className="plain remove"
                aria-label={`Remove question ${followUp.question || "untitled"}`}
                onClick={() => setFollowUps((current) => current.filter((_, i) => i !== index))}
              >
                Remove question
              </button>
            </article>
          ))}
        </fieldset>
      )}

      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
        </div>
      )}

      <div className="actions">
        <button type="button" className="primary" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button type="button" className="plain" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
        <span className="hint">Saving edits refreshes this memory&rsquo;s voice briefing.</span>
      </div>
    </div>
  );
}
