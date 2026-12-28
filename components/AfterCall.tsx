"use client";

import { useEffect, useRef, useState } from "react";
import { noteCall, takeFinishedCall } from "@/lib/after-call";
import { soundsUrgent } from "@/lib/care";
import { readableDate } from "@/lib/dates";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { listenOnce, type Listening } from "@/lib/listen-client";
import type { ExtractionResult, SavedFollowUp, SavedMemory } from "@/lib/memory";
import { deleteMemoryById, extractMemories, newRecapId, saveMemory, setQuestionStatus } from "@/lib/memory-client";
import { transcribe } from "@/lib/transcribe-client";
import { UrgentHelp } from "./UrgentHelp";

type Phase = "asking" | "listening" | "saving" | "saved" | "undoing";
/** What was already done for one recording, so a retry carries on from there. */
type Attempt = { id?: string; recording: Blob; language: LanguageCode; transcript?: string; draft?: ExtractionResult };
type Saved = { memory: SavedMemory; answered: SavedFollowUp[] };

/**
 * Asks for one thing after a call. It saves without the review form, because
 * the form is the slow part; what was kept is shown, with Undo beside it.
 */
export function AfterCall({ language, onChanged }: { language: LanguageCode; onChanged: () => void }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible" && !document.querySelector("dialog[open]") && takeFinishedCall()) {
        setOpen(true);
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  return open ? <Prompt language={language} onChanged={onChanged} onClose={() => setOpen(false)} /> : null;
}

function Prompt({
  language: usual,
  onChanged,
  onClose,
}: {
  language: LanguageCode;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("asking");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [problem, setProblem] = useState("");
  const [language, setLanguage] = useState(usual);
  const [unsaved, setUnsaved] = useState<Attempt | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listening = useRef<Listening | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    if (!dialog.current?.open) dialog.current?.showModal();
    dialog.current?.focus();
    return () => {
      alive.current = false;
      listening.current?.stop(false);
    };
  }, []);

  async function answer() {
    setProblem("");
    setPhase("listening");
    try {
      const current = await listenOnce({
        // People pause to think when retelling, so wait longer than for a question.
        pauseMs: 2_500,
        longestMs: 45_000,
        onLevel: (level) => button.current?.style.setProperty("--voice", level.toFixed(3)),
      });
      listening.current = current;
      if (!alive.current) return current.stop(false);
      const recording = await current.done;
      listening.current = null;
      if (!alive.current) return;
      if (!recording) throw new Error("Nothing was heard. Tap and say it again.");
      await keep({ id: newRecapId(), recording, language });
    } catch (reason) {
      if (!alive.current) return;
      setProblem(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
      setPhase("asking");
    }
  }

  /** Writes it down and saves it. If a step fails, nobody has to say it all again. */
  async function keep(attempt: Attempt) {
    setProblem("");
    setPhase("saving");
    setUnsaved(null);
    try {
      attempt.transcript ??= (await transcribe(attempt.recording, attempt.language, () => {})).trim();
      if (!alive.current) return;
      if (attempt.transcript) {
        attempt.draft ??= await extractMemories(attempt.transcript, attempt.language);
        if (!alive.current) return;
        const { id, transcript, draft } = attempt;
        const result = await saveMemory({ ...draft, id, transcript, language: attempt.language });
        if (!alive.current) return onChanged();
        setSaved(result);
        setPhase("saved");
        return;
      }
      setProblem("No speech was heard. Tap and say it again.");
    } catch (reason) {
      if (!alive.current) return;
      setUnsaved(attempt);
      setProblem(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
    }
    setPhase("asking");
  }

  async function undo() {
    if (!saved) return;
    setPhase("undoing");
    setProblem("");
    try {
      // One at a time: each change rewrites the same saved file.
      for (const question of saved.answered) await setQuestionStatus(question.id, "open");
      await deleteMemoryById(saved.memory.id);
      setSaved(null);
      setPhase("asking");
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : "This couldn't be undone. Try again.");
      setPhase("saved");
    }
  }

  const busy = phase === "saving" || phase === "undoing";

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className="talk"
      aria-labelledby="after-call-title"
      onClose={() => {
        if (saved) onChanged();
        onClose();
      }}
    >
      <div className="talk-top">
        <p className="brand">Call Maa</p>
        <button type="button" className="plain" disabled={busy} onClick={() => dialog.current?.close()}>
          {saved ? "Done" : "Not now"}
        </button>
      </div>

      {saved ? (
        <div className="after-saved">
          {soundsUrgent(saved.memory.transcript) && <UrgentHelp language={saved.memory.language} />}
          <h2 id="after-call-title">Saved for your next call</h2>
          <p className="talk-answer" lang={saved.memory.language}>
            {saved.memory.transcript}
          </p>
          <ul className="facts">
            {saved.memory.events.map((event) => (
              <li key={event.id}>
                <strong>{event.type}</strong>
                {event.date && `, ${readableDate(event.date)}`}
              </li>
            ))}
            {saved.answered.map((question) => (
              <li key={question.id}>
                Answered: <strong>{question.question}</strong>
              </li>
            ))}
          </ul>
          <button type="button" className="plain" disabled={busy} onClick={() => void undo()}>
            {phase === "undoing" ? "Undoing\u2026" : "Undo"}
          </button>
        </div>
      ) : (
        <div className="talk-middle">
          <h2 id="after-call-title">What&rsquo;s one thing Maa told you?</h2>
          <button
            ref={button}
            type="button"
            className="teep"
            data-phase={phase}
            disabled={busy}
            onClick={() => (phase === "listening" ? listening.current?.stop(true) : void answer())}
          >
            {phase === "listening" ? "Done" : phase === "saving" ? "Wait" : "Say it"}
          </button>
          <p className="status" role="status">
            {phase === "listening" ? "Listening" : phase === "saving" ? "Saving it" : "Ten seconds is enough"}
          </p>
          {phase === "asking" && unsaved && (
            <button type="button" className="primary" onClick={() => void keep(unsaved)}>
              Try saving again
            </button>
          )}
          {phase === "asking" && !unsaved && (
            <>
              <fieldset className="languages briefing-languages">
                <legend className="visually-hidden">Language you will speak</legend>
                {LANGUAGES.map(({ code, label, native }) => (
                  <label key={code}>
                    <input
                      type="radio"
                      name="after-call-language"
                      value={code}
                      checked={language === code}
                      onChange={() => setLanguage(code)}
                    />
                    <span lang={code}>{native}</span>
                    {native !== label && <span className="visually-hidden">{label}</span>}
                  </label>
                ))}
              </fieldset>
              <button
                type="button"
                className="plain"
                onClick={() => {
                  // Asks again the next time they come back to the app.
                  noteCall();
                  dialog.current?.close();
                }}
              >
                Still on the call
              </button>
            </>
          )}
        </div>
      )}
      {problem && (
        <p className="talk-problem" role="alert">
          {problem}
        </p>
      )}
    </dialog>
  );
}
