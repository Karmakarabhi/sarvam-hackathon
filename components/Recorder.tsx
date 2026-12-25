"use client";

import { useEffect, useRef, useState } from "react";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { MAX_SECONDS, transcribe } from "@/lib/transcribe-client";

type Status = "idle" | "starting" | "recording" | "working" | "done";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function Recorder() {
  const [status, setStatus] = useState<Status>("idle");
  const [language, setLanguage] = useState<LanguageCode>("bn-IN");
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [audio, setAudio] = useState<{ blob: Blob; url: string } | null>(null);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const button = useRef<HTMLButtonElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stopMeter = useRef<() => void>(() => {});
  const mounted = useRef(true);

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

  async function write(blob: Blob, reuse = false) {
    if (!reuse) setAudio({ blob, url: URL.createObjectURL(blob) });
    setError("");
    setCopied(false);
    setTranscript("");
    setProgress({ done: 0, total: 0 });
    setStatus("working");
    try {
      const text = await transcribe(blob, language, (done, total) => setProgress({ done, total }));
      if (!text) throw new Error("No speech was heard. Move closer to the microphone and try again.");
      setTranscript(text);
      setStatus("done");
    } catch (reason) {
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
        ? progress.total > 1
          ? `Writing it down, part ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
          : "Writing it down"
        : "Up to 3 minutes";

  return (
    <>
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

      {status === "done" && (
        <section className="result" aria-labelledby="result-title">
          <h2 id="result-title">What we heard</h2>
          <textarea
            lang={language}
            aria-label="Transcript"
            value={transcript}
            spellCheck={false}
            onChange={(event) => {
              setTranscript(event.target.value);
              setCopied(false);
            }}
          />
          <p className="hint">Fix anything we misheard, especially names, dates and medicines.</p>
          <div className="actions">
            {audio && <audio controls src={audio.url} aria-label="Your audio" />}
            <button type="button" className="plain" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy text"}
            </button>
          </div>
        </section>
      )}

      <p className="privacy">
        Audio is sent to Sarvam AI to be written down. This app doesn&rsquo;t save it. Ask your family before adding
        their voice.
      </p>
    </>
  );
}
