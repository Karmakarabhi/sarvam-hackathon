"use client";

import { useEffect, useRef, useState } from "react";
import { soundsUrgent } from "@/lib/care";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import type { ExtractionResult } from "@/lib/memory";
import { extractMemories } from "@/lib/memory-client";
import { SAMPLE_RECAPS } from "@/lib/samples";
import type { Slip } from "@/lib/slip";
import { readSlip } from "@/lib/slip-client";
import { MAX_SECONDS, transcribe } from "@/lib/transcribe-client";
import { ExtractionReview } from "./ExtractionReview";
import { SavedMemories } from "./SavedMemories";
import { UrgentHelp } from "./UrgentHelp";

type Status = "idle" | "starting" | "recording" | "working" | "done";

type Review =
  | { status: "loading" }
  | { status: "ready"; draft: ExtractionResult }
  | { status: "error"; error: string };

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function Recorder() {
  const [status, setStatus] = useState<Status>("idle");
  const [language, setLanguage] = useState<LanguageCode>("bn-IN");
  const [resultLanguage, setResultLanguage] = useState<LanguageCode>("bn-IN");
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [audio, setAudio] = useState<{ blob: Blob; url: string } | null>(null);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [sample, setSample] = useState(false);
  const [fromPhoto, setFromPhoto] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [answered, setAnswered] = useState<string[]>([]);
  const [savedVersion, setSavedVersion] = useState(0);

  const button = useRef<HTMLButtonElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stopMeter = useRef<() => void>(() => {});
  const mounted = useRef(true);
  const rememberRun = useRef(0);
  const slip = useRef<Slip | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stopMeter.current();
    };
  }, []);

  useEffect(() => () => void (audio && URL.revokeObjectURL(audio.url)), [audio]);

  useEffect(() => {
    if (status !== "recording") return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(elapsed);
      // Stop just short of the limit so the saved clip is always accepted.
      if (elapsed >= MAX_SECONDS - 1) stop();
    }, 250);
    return () => clearInterval(timer);
  }, [status]);

  /** Makes the red dot swell with the speaker's voice. */
  function startMeter(stream: MediaStream) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const draw = () => {
      analyser.getByteTimeDomainData(data);
      const peak = data.reduce((max, value) => Math.max(max, Math.abs(value - 128)), 0) / 128;
      button.current?.style.setProperty("--voice", peak.toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    draw();
    stopMeter.current = () => {
      cancelAnimationFrame(frame);
      button.current?.style.removeProperty("--voice");
      if (context.state !== "closed") void context.close();
      stopMeter.current = () => {};
    };
  }

  async function record() {
    setError("");
    setStatus("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setStatus(transcript ? "done" : "idle");
      setError("The microphone is blocked or missing. Allow it in your browser settings, or choose an audio file.");
      return;
    }
    if (!mounted.current) return stream.getTracks().forEach((track) => track.stop());

    const pieces: Blob[] = [];
    const media = new MediaRecorder(stream);
    media.ondataavailable = (event) => pieces.push(event.data);
    media.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      stopMeter.current();
      if (mounted.current) void write(new Blob(pieces, { type: media.mimeType }));
    };
    recorder.current = media;
    media.start();
    startMeter(stream);
    setSeconds(0);
    setStatus("recording");
  }

  function stop() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  function clearReview() {
    rememberRun.current++;
    setReview(null);
    setJustSaved(false);
  }

  /** Shows the whole flow with a made-up recap, for anyone without a recording. */
  function trySample() {
    const text = SAMPLE_RECAPS[language];
    setAudio(null);
    setError("");
    setCopied(false);
    setSample(true);
    setFromPhoto(false);
    setResultLanguage(language);
    setTranscript(text);
    setStatus("done");
    void remember(text, language);
  }

  async function remember(recap = transcript, spoken = resultLanguage) {
    const text = recap.trim();
    if (!text) return;
    const token = ++rememberRun.current;
    setJustSaved(false);
    // An unedited paper is already sorted into fields, so nothing is guessed again.
    if (slip.current?.text === text) return setReview({ status: "ready", draft: slip.current.draft });
    setReview({ status: "loading" });
    try {
      const draft = await extractMemories(text, spoken);
      if (mounted.current && rememberRun.current === token) setReview({ status: "ready", draft });
    } catch (reason) {
      if (mounted.current && rememberRun.current === token) {
        setReview({
          status: "error",
          error: reason instanceof Error ? reason.message : "This recap couldn't be read. Try again.",
        });
      }
    }
  }

  async function write(blob: Blob, reuse = false) {
    if (!reuse) setAudio({ blob, url: URL.createObjectURL(blob) });
    clearReview();
    setSample(false);
    setFromPhoto(false);
    setError("");
    setCopied(false);
    setTranscript("");
    setProgress({ done: 0, total: 0 });
    setStatus("working");
    const spokenLanguage = language;
    try {
      const text = await transcribe(blob, spokenLanguage, (done, total) => setProgress({ done, total }));
      if (!text) throw new Error("No speech was heard. Move closer to the microphone and try again.");
      setResultLanguage(spokenLanguage);
      setTranscript(text);
      setStatus("done");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
      setStatus("idle");
    }
  }

  /** A photo of an appointment slip or invitation becomes a recap to check. */
  async function readPhoto(photo: File) {
    clearReview();
    setAudio(null);
    setSample(false);
    setFromPhoto(true);
    setError("");
    setCopied(false);
    setTranscript("");
    setStatus("working");
    const chosen = language;
    try {
      const read = await readSlip(photo, chosen);
      if (!mounted.current) return;
      slip.current = read;
      setResultLanguage(chosen);
      setTranscript(read.text);
      setStatus("done");
    } catch (reason) {
      if (!mounted.current) return;
      setError(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
      setStatus("idle");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
    } catch {
      setError("Couldn't copy the text. Select it and copy it yourself.");
    }
  }

  const recording = status === "recording";
  const busy = status === "working" || status === "starting";
  const message = recording
    ? `Listening, ${clock(seconds)}`
    : status === "starting"
      ? "Waiting for the microphone"
      : status === "working"
        ? fromPhoto
          ? "Reading the paper"
          : progress.total > 1
          ? `Writing it down, part ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
          : "Writing it down"
        : "Up to 3 minutes";

  return (
    <SavedMemories version={savedVersion}>
      <h1>What did Maa tell you?</h1>
      <p className="intro">
        Say it in your own words after a call, or add the voice note she sent. Before your next call, you&rsquo;ll hear a
        short spoken reminder of what to ask her.
      </p>

      <fieldset className="languages" disabled={recording || busy}>
        <legend>Spoken language</legend>
        {LANGUAGES.map(({ code, label, native }) => (
          <label key={code}>
            <input
              type="radio"
              name="language"
              value={code}
              checked={language === code}
              onChange={() => setLanguage(code)}
            />
            <span lang={code}>{native}</span>
            {native !== label && <span className="visually-hidden">{label}</span>}
          </label>
        ))}
      </fieldset>

      <div className="capture">
        <button
          ref={button}
          type="button"
          className="teep"
          data-recording={recording}
          disabled={busy}
          onClick={recording ? stop : record}
        >
          {recording ? "Stop" : "Record"}
        </button>
        <div className="capture-side">
          <p className="status">{message}</p>
          <label className="file" data-disabled={recording || busy}>
            <input
              type="file"
              accept="audio/*,.opus,.ogg,.m4a"
              disabled={recording || busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void write(file);
              }}
            />
            Choose an audio file
          </label>
          <label className="file" data-disabled={recording || busy}>
            <input
              type="file"
              accept="image/*,application/pdf"
              disabled={recording || busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void readPhoto(file);
              }}
            />
            Add a photo of a slip or invitation
          </label>
          {/* Hidden while your own recap is on screen, so a tap can't replace it. */}
          {(status !== "done" || sample || justSaved) && (
            <button type="button" className="plain" disabled={recording || busy} onClick={trySample}>
              Try a sample
            </button>
          )}
        </div>
      </div>

      <p className="visually-hidden" role="status">
        {recording ? "Recording" : status === "working" ? "Writing it down" : status === "done" ? "Transcript ready" : ""}
      </p>

      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          {audio && !recording && !busy && status !== "done" && (
            <button type="button" className="plain" onClick={() => void write(audio.blob, true)}>
              Try again
            </button>
          )}
        </div>
      )}

      {status === "done" && !justSaved && soundsUrgent(transcript) && <UrgentHelp language={resultLanguage} />}

      {status === "done" && (
        <section className="result" aria-labelledby="result-title">
          <h2 id="result-title">{sample ? "A sample recap" : fromPhoto ? "What the paper says" : "What we heard"}</h2>
          <textarea
            lang={resultLanguage}
            aria-label="Transcript"
            value={transcript}
            spellCheck={false}
            onChange={(event) => {
              setTranscript(event.target.value);
              setCopied(false);
              if (review || justSaved) clearReview();
            }}
          />
          <p className="hint">
            {sample
              ? "This recap is made up. Save it to hear the briefing, and delete it whenever you like."
              : fromPhoto
                ? "Check it against the paper, especially the date."
                : "Fix anything we misheard, especially names, dates and medicines."}
          </p>
          <div className="actions">
            {audio && <audio controls src={audio.url} aria-label="Your audio" />}
            <button type="button" className="plain" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy text"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!transcript.trim() || review?.status === "loading" || review?.status === "ready"}
              onClick={() => void remember()}
            >
              {review?.status === "loading" ? "Reading your recap…" : "Remember this"}
            </button>
          </div>
        </section>
      )}

      {status === "done" && review?.status === "error" && (
        <div className="error" role="alert">
          <p>{review.error}</p>
          <button type="button" className="plain" onClick={() => void remember()}>
            Try again
          </button>
        </div>
      )}

      {status === "done" && review?.status === "ready" && (
        <ExtractionReview
          transcript={transcript.trim()}
          language={resultLanguage}
          draft={review.draft}
          sample={sample}
          onDiscard={clearReview}
          onSaved={({ answered }) => {
            clearReview();
            setAnswered(answered.map((item) => item.question));
            setJustSaved(true);
            setSavedVersion((value) => value + 1);
          }}
        />
      )}

      {status === "done" && justSaved && !review && (
        <p className="saved-note" role="status">
          Saved. Your briefing is at the top of the page.
          {answered.length > 0 && ` This answered: ${answered.join(" ")} If that\u2019s wrong, tap Ask again beside it below.`}
        </p>
      )}
    </SavedMemories>
  );
}
