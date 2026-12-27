"use client";

import { useEffect, useRef, useState } from "react";
import type { SavedEvent, SavedMemory } from "@/lib/memory";
import { deleteMemoryById, loadMemories } from "@/lib/memory-client";
import { BeforeCall } from "./BeforeCall";

function savedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function statusText(status: string): string {
  if (status === "asked") return "Already asked";
  if (status === "done") return "Answered";
  return "Open question";
}

function whenText(event: SavedEvent): string | null {
  let formatted: string | null = null;
  if (event.date) {
    const [year, month, day] = event.date.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    formatted = date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  if (formatted && event.dateText) return `${formatted} (${event.dateText})`;
  return formatted ?? event.dateText;
}

export function SavedMemories({ version }: { version: number }) {
  const [memories, setMemories] = useState<SavedMemory[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string; relationship: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    setError("");
    loadMemories()
      .then((book) => {
        if (generation.current !== current) return;
        setMemories(book.memories);
        setPeople(book.people);
      })
      .catch((reason) => {
        if (generation.current !== current) return;
        setError(reason instanceof Error ? reason.message : "Saved memories couldn't be opened. Try again.");
      })
      .finally(() => {
        if (generation.current === current) setLoading(false);
      });
    return () => {
      if (generation.current === current) generation.current++;
    };
  }, [version, attempt]);

  async function remove(memory: SavedMemory) {
    if (!window.confirm("Delete this memory, its transcript, events and questions?")) return;
    setDeleting(memory.id);
    setError("");
    try {
      await deleteMemoryById(memory.id);
      // Invalidate any load already in flight, then reload the saved list.
      generation.current++;
      setMemories((current) => current.filter((item) => item.id !== memory.id));
      setAttempt((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This memory couldn't be deleted. Try again.");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <section className="saved" aria-labelledby="saved-title">
      <div className="section-head">
        <h2 id="saved-title">What we remember</h2>
        <p className="hint">Saved from your recaps. Delete anything you don&rsquo;t want kept.</p>
      </div>

      {memories.length > 0 && <BeforeCall key={memories[0].id} memory={memories[0]} />}

      {people.length > 0 && (
        <div className="people-map">
          <h3>People</h3>
          <ul className="chips">
            {people.map((person) => (
              <li className="chip" key={person.id}>
                <strong>{person.name}</strong>
                {person.relationship && <span> · {person.relationship}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          {deleting === null && (
            <button type="button" className="plain" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </button>
          )}
        </div>
      )}

      {loading && memories.length === 0 && !error && <p className="hint">Opening your memories…</p>}

      {!loading && !error && memories.length === 0 && (
        <p className="empty">Nothing saved yet. Record a recap above and tap &ldquo;Remember this&rdquo; to keep it.</p>
      )}

      <div className="memories">
        {memories.map((memory) => (
          <article className="memory" key={memory.id}>
            <header className="memory-head">
              <p className="memory-date">{savedAt(memory.createdAt)}</p>
              <button
                type="button"
                className="plain remove"
                disabled={deleting !== null}
                aria-label={`Delete memory from ${savedAt(memory.createdAt)}`}
                onClick={() => void remove(memory)}
              >
                {deleting === memory.id ? "Deleting…" : "Delete memory"}
              </button>
            </header>

            <details className="transcript">
              <summary>What was said</summary>
              <p lang={memory.language}>{memory.transcript}</p>
            </details>

            {memory.events.length > 0 && (
              <div className="memory-group">
                <h3>Events</h3>
                <ul className="facts">
                  {memory.events.map((event) => {
                    const when = whenText(event);
                    const meta = [when, event.person].filter(Boolean).join(" · ");
                    return (
                      <li key={event.id}>
                        <p className="fact-line">
                          <strong>{event.type}</strong>
                        </p>
                        {meta && <p className="fact-meta">{meta}</p>}
                        <p className="fact-quote">&ldquo;{event.quote}&rdquo;</p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {memory.followUps.length > 0 && (
              <div className="memory-group">
                <h3>Questions for your next call</h3>
                <ul className="facts">
                  {memory.followUps.map((followUp) => {
                    const meta = [followUp.person, statusText(followUp.status)].filter(Boolean).join(" · ");
                    return (
                      <li key={followUp.id}>
                        <p className="fact-line">
                          <strong>{followUp.question}</strong>
                        </p>
                        {meta && <p className="fact-meta">{meta}</p>}
                        <p className="fact-quote">&ldquo;{followUp.quote}&rdquo;</p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
