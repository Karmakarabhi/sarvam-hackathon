"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { forgetBriefing } from "@/lib/briefing-client";
import { readableDate } from "@/lib/dates";
import { LIMITS, todayInIndia, type SavedEvent, type SavedMemory, type SavedPerson } from "@/lib/memory";
import {
  deleteMemoryById,
  loadMemories,
  removePerson,
  setQuestionStatus,
  updatePersonRelationship,
  type MemoryUpdateResult,
} from "@/lib/memory-client";
import { urgentRecap } from "@/lib/care";
import { pushSupport } from "@/lib/push-client";
import { AfterCall } from "./AfterCall";
import { AskReminder } from "./AskReminder";
import { BeforeCall } from "./BeforeCall";
import { MaaCity } from "./MaaCity";
import { MemoryEditor } from "./MemoryEditor";
import { UrgentHelp } from "./UrgentHelp";

const SORTED_KEY = "call-maa:urgent-sorted";

function readSorted(): string | null {
  try {
    return window.localStorage.getItem(SORTED_KEY);
  } catch {
    return null;
  }
}

function storeSorted(id: string): void {
  try {
    window.localStorage.setItem(SORTED_KEY, id);
  } catch {
    // Without storage the notice only comes back after a reload.
  }
}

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
  const formatted = event.date ? readableDate(event.date) : null;
  if (formatted && event.dateText && !formatted.includes(event.dateText)) return `${formatted} (${event.dateText})`;
  return formatted ?? event.dateText;
}

const RETURNING_KEY = "call-maa:has-memories";

/** Lets a returning visitor's page hold a place for the briefing while it loads. */
function rememberReturning(returning: boolean): void {
  try {
    if (returning) window.localStorage.setItem(RETURNING_KEY, "1");
    else window.localStorage.removeItem(RETURNING_KEY);
  } catch {
    // Private mode may block storage; the briefing still appears once loaded.
  }
}

/** The next briefing, then the recorder (`children`), then everything saved. */
export function SavedMemories({ version, children }: { version: number; children: ReactNode }) {
  const [memories, setMemories] = useState<SavedMemory[]>([]);
  const [people, setPeople] = useState<SavedPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [whoDrafts, setWhoDrafts] = useState<Record<string, string>>({});
  const [removingPerson, setRemovingPerson] = useState<string | null>(null);
  const [savingPerson, setSavingPerson] = useState<string | null>(null);
  const [whoError, setWhoError] = useState<{ id: string; message: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [updateNote, setUpdateNote] = useState("");
  const [briefingEpoch, setBriefingEpoch] = useState(0);
  const [changingQuestion, setChangingQuestion] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const generation = useRef(0);
  const [loadedVersion, setLoadedVersion] = useState(version);
  const shownVersion = useRef(version);

  const [sorted, setSorted] = useState<string | null>(null);
  useEffect(() => setSorted(readSorted()), []);
  const urgent = urgentRecap(memories, todayInIndia());

  const [suggestHomeScreen, setSuggestHomeScreen] = useState(false);
  useEffect(() => setSuggestHomeScreen(pushSupport() === "add-to-home"), []);

  useEffect(() => {
    try {
      setReturning(window.localStorage.getItem(RETURNING_KEY) === "1");
    } catch {
      // Private mode may block storage.
    }
  }, []);

  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    setError("");
    loadMemories()
      .then((book) => {
        if (generation.current !== current) return;
        setMemories(book.memories);
        setPeople(book.people);
        setLoadedVersion(version);
        rememberReturning(book.memories.length > 0);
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

  // After a save, bring the new briefing into view: it sits above the recorder.
  useEffect(() => {
    if (shownVersion.current === loadedVersion) return;
    shownVersion.current = loadedVersion;
    const title = document.getElementById("before-call-title");
    if (!title) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    title.focus({ preventScroll: true });
    title.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }, [loadedVersion]);

  async function remove(memory: SavedMemory) {
    if (!window.confirm("Delete this memory, its transcript, events and questions?")) return;
    setDeleting(memory.id);
    setError("");
    try {
      await deleteMemoryById(memory.id);
      // Invalidate any load already in flight, then reload the saved list.
      generation.current++;
      if (editingId === memory.id) setEditingId(null);
      setUpdateNote("");
      setMemories((current) => current.filter((item) => item.id !== memory.id));
      setAttempt((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This memory couldn't be deleted. Try again.");
    } finally {
      setDeleting(null);
    }
  }

  function handleEdited(result: MemoryUpdateResult) {
    const wasLatest = memories[0]?.id === result.memory.id;
    forgetBriefing(result.memory.id);
    setEditingId(null);
    setMemories((current) => current.map((item) => (item.id === result.memory.id ? result.memory : item)));
    setUpdateNote(
      result.dropped > 0
        ? `Memory updated. ${result.dropped} ${result.dropped === 1 ? "point was" : "points were"} removed because the source words didn't match the transcript.`
        : "Memory updated. Its voice briefing will be prepared again.",
    );
    if (wasLatest) setBriefingEpoch((value) => value + 1);
  }

  async function saveWho(person: SavedPerson) {
    const relationship = (whoDrafts[person.id] ?? "").replace(/\s+/g, " ").trim();
    if (!relationship) return;
    setSavingPerson(person.id);
    setWhoError(null);
    try {
      const updated = await updatePersonRelationship(person.id, relationship);
      setPeople((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setWhoDrafts((current) => {
        const next = { ...current };
        delete next[person.id];
        return next;
      });
    } catch (reason) {
      setWhoError({
        id: person.id,
        message: reason instanceof Error ? reason.message : "This person couldn't be updated. Try again.",
      });
    } finally {
      setSavingPerson(null);
    }
  }

  async function forgetPerson(person: SavedPerson) {
    if (!window.confirm(`Remove ${person.name} from People? Recaps that mention this name stay as they are.`)) return;
    setRemovingPerson(person.id);
    setError("");
    try {
      await removePerson(person.id);
      setPeople((current) => current.filter((item) => item.id !== person.id));
      // The button that was tapped is gone, so keep the keyboard's place nearby.
      document.getElementById("saved-title")?.focus({ preventScroll: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This person couldn't be removed. Try again.");
    } finally {
      setRemovingPerson(null);
    }
  }

  async function changeQuestion(id: string, status: "open" | "done") {
    setChangingQuestion(id);
    setError("");
    try {
      await setQuestionStatus(id, status);
      const holds = (memory: SavedMemory) => memory.followUps.some((item) => item.id === id);
      setMemories((current) =>
        current.map((memory) =>
          holds(memory)
            ? {
                ...memory,
                // Its briefing may still suggest this question, so the server cleared it.
                briefings: [],
                followUps: memory.followUps.map((item) => (item.id === id ? { ...item, status } : item)),
              }
            : memory,
        ),
      );
      memories.filter(holds).forEach((memory) => forgetBriefing(memory.id));
      if (memories[0] && holds(memories[0])) setBriefingEpoch((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This question couldn't be updated. Try again.");
    } finally {
      setChangingQuestion(null);
    }
  }

  const unknownPeople = people.filter((person) => !person.relationship);

  const today = todayInIndia();

  return (
    <>
      {urgent && urgent.id !== sorted && (
        <UrgentHelp
          language={urgent.language}
          onDismiss={() => {
            storeSorted(urgent.id);
            setSorted(urgent.id);
          }}
        />
      )}

      {memories.length > 0 ? (
        <BeforeCall key={`${memories[0].id}:${briefingEpoch}`} memories={memories} />
      ) : (
        loading &&
        returning && (
          <p className="before-call briefing-placeholder" role="status">
            Opening your briefing&hellip;
          </p>
        )
      )}

      {memories.length > 0 && (
        <AfterCall
          language={memories[0].language}
          onChanged={() => setAttempt((value) => value + 1)}
        />
      )}

      {children}

      {!loading && memories.length === 0 && suggestHomeScreen && (
        <p className="hint home-screen">
          Want notifications on iPhone? First tap Share, then Add to Home Screen, and record from there. Memories saved
          in Safari don&rsquo;t move across.
        </p>
      )}

      {!loading && memories.length === 0 && <MaaCity />}

      <section className="saved" aria-labelledby="saved-title">
        <div className="section-head">
          <h2 id="saved-title" tabIndex={-1}>What we remember</h2>
          <p className="hint">Saved from your recaps. Edit or delete anything you don&rsquo;t want kept.</p>
        </div>

        {updateNote && (
          <p className="saved-note" role="status">
            {updateNote}
          </p>
        )}

        {people.length > 0 && (
          <div className="people-map">
            <h3>People</h3>
            <ul className="chips">
              {people.map((person) => (
                <li className="chip" key={person.id}>
                  <strong>{person.name}</strong>
                  {person.relationship && <span> · {person.relationship}</span>}
                  <button
                    type="button"
                    className="plain"
                    disabled={removingPerson !== null}
                    aria-label={`Remove ${person.name} from People`}
                    onClick={() => void forgetPerson(person)}
                  >
                    {removingPerson === person.id ? "Removing\u2026" : "Remove"}
                  </button>
                </li>
              ))}
            </ul>

            {unknownPeople.length > 0 && (
              <div className="who-is">
                <p className="who-is-title">Who is this?</p>
                {unknownPeople.map((person) => {
                  const saving = savingPerson === person.id;
                  const draft = whoDrafts[person.id] ?? "";
                  return (
                    <form
                      className="who-is-row"
                      key={person.id}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveWho(person);
                      }}
                    >
                      <label htmlFor={`who-is-${person.id}`}>
                        Who is <strong>{person.name}</strong>?
                      </label>
                      <div className="who-is-controls">
                        <input
                          id={`who-is-${person.id}`}
                          value={draft}
                          maxLength={LIMITS.relationship}
                          placeholder="e.g. neighbour, Maa's doctor"
                          disabled={saving}
                          onChange={(event) => {
                            const value = event.target.value;
                            setWhoDrafts((current) => ({ ...current, [person.id]: value }));
                          }}
                        />
                        <button type="submit" className="plain" disabled={saving || !draft.trim()}>
                          {saving ? "Saving…" : "Save"}
                        </button>
                      </div>
                      {whoError?.id === person.id && (
                        <p className="who-is-error" role="alert">
                          {whoError.message}
                        </p>
                      )}
                    </form>
                  );
                })}
              </div>
            )}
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
                <div className="memory-actions">
                  {editingId !== memory.id && (
                    <button
                      type="button"
                      className="plain remove"
                      disabled={deleting !== null}
                      aria-label={`Edit memory from ${savedAt(memory.createdAt)}`}
                      onClick={() => {
                        setEditingId(memory.id);
                        setUpdateNote("");
                      }}
                    >
                      Edit memory
                    </button>
                  )}
                  <button
                    type="button"
                    className="plain remove"
                    disabled={deleting !== null}
                    aria-label={`Delete memory from ${savedAt(memory.createdAt)}`}
                    onClick={() => void remove(memory)}
                  >
                    {deleting === memory.id ? "Deleting…" : "Delete memory"}
                  </button>
                </div>
              </header>

              {editingId === memory.id ? (
                <MemoryEditor memory={memory} onCancel={() => setEditingId(null)} onSaved={handleEdited} />
              ) : (
                <>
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
                              {event.date && event.date >= today && <AskReminder event={event} />}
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
                              <button
                                type="button"
                                className="plain"
                                disabled={changingQuestion !== null}
                                aria-label={`${followUp.status === "open" ? "Mark as answered" : "Ask again"}: ${followUp.question}`}
                                onClick={() => void changeQuestion(followUp.id, followUp.status === "open" ? "done" : "open")}
                              >
                                {followUp.status === "open" ? "Mark as answered" : "Ask again"}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
