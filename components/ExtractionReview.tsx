"use client";

import { useRef, useState } from "react";
import {
  LIMITS,
  normalizeName,
  type DraftEvent,
  type DraftFollowUp,
  type DraftPerson,
  type ExtractionResult,
  type LanguageCode,
} from "@/lib/memory";
import { newRecapId, saveMemory, type SavedMemoryResult } from "@/lib/memory-client";

type Props = {
  transcript: string;
  language: LanguageCode;
  draft: ExtractionResult;
  sample: boolean;
  onSaved: (result: SavedMemoryResult) => void;
  onDiscard: () => void;
};

type PersonItem = DraftPerson & { key: string };

function replaceAt<T>(list: T[], index: number, patch: Partial<T>): T[] {
  return list.map((item, i) => (i === index ? { ...item, ...patch } : item));
}

function removeAt<T>(list: T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

function SourceQuote({ quote }: { quote: string }) {
  return (
    <blockquote className="quote">
      <span className="quote-label">From the transcript</span>
      &ldquo;{quote}&rdquo;
    </blockquote>
  );
}

export function ExtractionReview({ transcript, language, draft, sample, onSaved, onDiscard }: Props) {
  const [people, setPeople] = useState<PersonItem[]>(() =>
    draft.people.map((person, index) => ({ ...person, key: String(index) })),
  );
  const [events, setEvents] = useState<DraftEvent[]>(draft.events);
  const [followUps, setFollowUps] = useState<DraftFollowUp[]>(draft.followUps);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const id = useRef<string | undefined>(undefined);

  const total = people.length + events.length + followUps.length;

  async function submit() {
    setSaving(true);
    setError("");
    try {
      // If someone was renamed here, carry the new name into the events and
      // questions that pointed at their old name.
      const renames = new Map<string, string>();
      for (const person of people) {
        const original = draft.people[Number(person.key)];
        const from = original ? normalizeName(original.name) : "";
        const to = person.name.trim();
        if (from && to && normalizeName(to) !== from) renames.set(from, to);
      }
      const renamePerson = (name: string | null): string | null => {
        if (!name) return null;
        return renames.get(normalizeName(name)) ?? name;
      };

      id.current ??= newRecapId();
      const result = await saveMemory({
        id: id.current,
        sample,
        transcript,
        language,
        people: people
          .map((person) => ({
            name: person.name.trim(),
            relationship: person.relationship?.trim() || null,
            quote: person.quote,
          }))
          .filter((person) => person.name),
        events: events
          .map((event) => ({
            ...event,
            type: event.type.trim(),
            date: event.date || null,
            dateText: event.dateText?.trim() || null,
            person: renamePerson(event.person)?.trim() || null,
          }))
          .filter((event) => event.type),
        followUps: followUps
          .map((followUp) => ({
            ...followUp,
            question: followUp.question.trim(),
            person: renamePerson(followUp.person)?.trim() || null,
          }))
          .filter((followUp) => followUp.question),
      });
      onSaved(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This memory couldn't be saved. Try again.");
      setSaving(false);
    }
  }

  return (
    <section className="review" aria-labelledby="review-title">
      <div className="section-head">
        <h2 id="review-title">Check before saving</h2>
        <p className="hint">Every point shows the words it came from. Edit or remove anything that isn&rsquo;t right.</p>
      </div>

      {draft.dropped > 0 && (
        <p className="notice">
          We left out {draft.dropped} {draft.dropped === 1 ? "detail" : "details"} that couldn&rsquo;t be matched to the
          transcript.
        </p>
      )}

      {total === 0 && (
        <p className="empty">
          We didn&rsquo;t find clear events, people or questions in this recap. You can still save the transcript.
        </p>
      )}

      {people.length > 0 && (
        <fieldset className="review-group">
          <legend>People</legend>
          {people.map((person, index) => (
            <article className="item" key={person.key}>
              <div className="fields">
                <label className="field">
                  <span>Name</span>
                  <input
                    value={person.name}
                    maxLength={LIMITS.name}
                    onChange={(event) => setPeople(replaceAt(people, index, { name: event.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Relationship</span>
                  <input
                    value={person.relationship ?? ""}
                    maxLength={LIMITS.relationship}
                    placeholder="Only if it was said, e.g. neighbour"
                    onChange={(event) =>
                      setPeople(replaceAt(people, index, { relationship: event.target.value || null }))
                    }
                  />
                </label>
              </div>
              <SourceQuote quote={person.quote} />
              <button
                type="button"
                className="plain remove"
                aria-label={`Remove person ${person.name || "unnamed"}`}
                onClick={() => setPeople(removeAt(people, index))}
              >
                Remove person
              </button>
            </article>
          ))}
        </fieldset>
      )}

      {events.length > 0 && (
        <fieldset className="review-group">
          <legend>Events</legend>
          {events.map((event, index) => (
            <article className="item" key={index}>
              <div className="fields">
                <label className="field">
                  <span>What happened</span>
                  <input
                    value={event.type}
                    maxLength={LIMITS.type}
                    onChange={(input) => setEvents(replaceAt(events, index, { type: input.target.value }))}
                  />
                </label>
                <label className="field field-date">
                  <span>Date</span>
                  <input
                    type="date"
                    value={event.date ?? ""}
                    onChange={(input) => setEvents(replaceAt(events, index, { date: input.target.value || null }))}
                  />
                </label>
                <label className="field">
                  <span>Date in words</span>
                  <input
                    value={event.dateText ?? ""}
                    maxLength={LIMITS.dateText}
                    placeholder="e.g. 3 November, tomorrow"
                    onChange={(input) => setEvents(replaceAt(events, index, { dateText: input.target.value || null }))}
                  />
                </label>
                <label className="field">
                  <span>Person</span>
                  <input
                    value={event.person ?? ""}
                    maxLength={LIMITS.name}
                    placeholder="Who it is about"
                    onChange={(input) => setEvents(replaceAt(events, index, { person: input.target.value || null }))}
                  />
                </label>
              </div>
              <SourceQuote quote={event.quote} />
              <button
                type="button"
                className="plain remove"
                aria-label={`Remove event ${event.type || "untitled"}`}
                onClick={() => setEvents(removeAt(events, index))}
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
            <article className="item" key={index}>
              <div className="fields">
                <label className="field field-wide">
                  <span>Question</span>
                  <input
                    value={followUp.question}
                    maxLength={LIMITS.question}
                    onChange={(input) => setFollowUps(replaceAt(followUps, index, { question: input.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Person</span>
                  <input
                    value={followUp.person ?? ""}
                    maxLength={LIMITS.name}
                    placeholder="Who it is about"
                    onChange={(input) =>
                      setFollowUps(replaceAt(followUps, index, { person: input.target.value || null }))
                    }
                  />
                </label>
              </div>
              <SourceQuote quote={followUp.quote} />
              <button
                type="button"
                className="plain remove"
                aria-label={`Remove question ${followUp.question || "untitled"}`}
                onClick={() => setFollowUps(removeAt(followUps, index))}
              >
                Remove question
              </button>
            </article>
          ))}
        </fieldset>
      )}

      <div className="actions">
        <button type="button" className="primary" disabled={saving} onClick={() => void submit()}>
          {saving ? "Saving…" : "Save to memories"}
        </button>
        <button type="button" className="plain" disabled={saving} onClick={onDiscard}>
          Discard
        </button>
      </div>
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
        </div>
      )}
    </section>
  );
}
