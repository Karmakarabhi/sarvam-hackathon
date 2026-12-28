"use client";

import { useEffect, useRef, useState } from "react";
import { briefingAudioUrl, isValidPhone, prepareBriefing, telHref } from "@/lib/briefing-client";
import { noteCall } from "@/lib/after-call";
import { stripBriefingTags } from "@/lib/briefing";
import { readCity } from "@/lib/city-client";
import type { LanguageCode } from "@/lib/languages";
import { listenOnce, type Listening } from "@/lib/listen-client";
import type { Turn } from "@/lib/talk";
import { transcribe } from "@/lib/transcribe-client";

type Phase = "preparing" | "blocked" | "speaking" | "listening" | "thinking" | "resting";

// A moment of silence. Playing it on the first tap lets iPhones play answers later.
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";

const STATUS: Record<Phase, string> = {
  preparing: "Getting your briefing",
  blocked: "Your briefing is ready",
  speaking: "Tap to interrupt and ask",
  listening: "Listening. Ask anything about Maa",
  thinking: "Thinking",
  resting: "Tap and ask, for example “What should I ask Maa today?”",
};

/** A hands-free conversation: it speaks, listens, answers, and listens again. */
export function Talk({
  memoryId,
  language,
  opening,
  phone,
  onClose,
}: {
  memoryId: string;
  language: LanguageCode;
  /** Start by speaking the briefing (from a notification) or by listening. */
  opening: "briefing" | "listen";
  phone: string;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>(opening === "briefing" ? "preparing" : "listening");
  const [caption, setCaption] = useState("");
  const [asked, setAsked] = useState("");
  const [problem, setProblem] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const turns = useRef<Turn[]>([]);
  const run = useRef(0);
  const listening = useRef<Listening | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.focus();
    if (opening === "briefing") void openWithBriefing();
    else {
      const player = audio.current;
      if (player) {
        player.src = SILENCE;
        void player.play().catch(() => {});
      }
      void listen();
    }
    return () => {
      run.current++;
      listening.current?.stop(false);
      audio.current?.pause();
    };
    // Runs once: the parent mounts a new Talk for each conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openWithBriefing() {
    const token = ++run.current;
    try {
      const { briefing } = await prepareBriefing(memoryId, language);
      if (run.current !== token) return;
      setCaption(stripBriefingTags(briefing.text));
      if (briefing.hasAudio) await speak(briefingAudioUrl(memoryId, language), token);
      else setPhase("resting");
    } catch (reason) {
      if (run.current === token) rest(reason);
    }
  }

  function rest(reason?: unknown) {
    if (reason) setProblem(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
    setPhase("resting");
  }

  async function speak(source: string, token: number) {
    const player = audio.current;
    if (!player) return;
    player.src = source;
    setPhase("speaking");
    try {
      await player.play();
    } catch {
      // Phones may refuse to play sound before the first tap.
      if (run.current === token) setPhase("blocked");
    }
  }

  async function listen() {
    const token = ++run.current;
    listening.current?.stop(false);
    listening.current = null;
    audio.current?.pause();
    setProblem("");
    setPhase("listening");

    try {
      const current = await listenOnce({
        onLevel: (level) => button.current?.style.setProperty("--voice", level.toFixed(3)),
      });
      if (run.current !== token) return current.stop(false);
      listening.current = current;
      const recording = await current.done;
      if (run.current !== token) return;
      listening.current = null;
      if (recording) await answer(recording, token);
      else setPhase("resting");
    } catch (reason) {
      if (run.current === token) rest(reason);
    }
  }

  async function answer(recording: Blob, token: number) {
    setPhase("thinking");
    try {
      const question = (await transcribe(recording, language, () => {}, "question")).trim();
      if (run.current !== token) return;
      if (!question) return rest();
      setAsked(question);
      setCaption("");
      const response = await fetch("/api/talk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, language, turns: turns.current, place: readCity() }),
      }).catch(() => {
        throw new Error("Couldn't reach the app. Check your internet connection and try again.");
      });
      const body = await response.json().catch(() => null);
      if (run.current !== token) return;
      if (!response.ok || typeof body?.answer !== "string") {
        throw new Error(body?.error ?? "Call Maa couldn't answer just now. Try again.");
      }
      turns.current = [...turns.current, { question, answer: body.answer }].slice(-6);
      setCaption(body.answer);
      if (body.audio) await speak(body.audio, token);
      else rest(new Error("The voice isn't available right now, so here is the answer in words."));
    } catch (reason) {
      if (run.current === token) rest(reason);
    }
  }

  function tap() {
    if (phase === "blocked") {
      const token = run.current;
      setPhase("speaking");
      // Tapping again pauses the sound, which must not count as a failure.
      void audio.current?.play().catch((reason) => run.current === token && rest(reason));
    } else if (phase === "listening") listening.current?.stop(true);
    else if (phase === "speaking" || phase === "resting") void listen();
  }

  const busy = phase === "preparing" || phase === "thinking";
  const label = { preparing: "Wait", thinking: "Wait", blocked: "Listen", speaking: "Ask", listening: "Done", resting: "Ask" }[
    phase
  ];

  return (
    <dialog ref={dialog} tabIndex={-1} className="talk" aria-label="Talk to Call Maa" onClose={onClose}>
      <div className="talk-top">
        <p className="brand">Call Maa</p>
        <button type="button" className="plain" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>

      <div className="talk-middle">
        <button ref={button} type="button" className="teep" data-phase={phase} disabled={busy} onClick={tap}>
          {label}
        </button>
        <p className="status" role="status">
          {STATUS[phase]}
        </p>
        {problem && (
          <p className="talk-problem" role="alert">
            {problem}
          </p>
        )}
      </div>

      <div className="talk-words" lang={language}>
        {asked && <p className="talk-asked">{asked}</p>}
        {caption && <p className="talk-answer">{caption}</p>}
      </div>

      {isValidPhone(phone) && (
        <a className="primary call-button" href={telHref(phone)}
          onClick={() => {
            noteCall();
            // Lets go of the microphone before the call starts.
            dialog.current?.close();
          }}
        >
          Call Maa
        </a>
      )}
      <audio
        ref={audio}
        onEnded={(event) => {
          // The silent clip that unlocks sound must not restart the microphone.
          if (!event.currentTarget.src.startsWith(SILENCE.slice(0, 22))) void listen();
        }}
      />
    </dialog>
  );
}
