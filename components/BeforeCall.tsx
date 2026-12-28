"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isBriefingStale, stripBriefingTags } from "@/lib/briefing";
import { readableDate } from "@/lib/dates";
import {
  briefingAudioUrl,
  isValidPhone,
  prepareBriefing,
  readBriefingLanguage,
  readPhone,
  storeBriefingLanguage,
  storePhone,
  telHref,
} from "@/lib/briefing-client";
import { noteCall } from "@/lib/after-call";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { todayInIndia, type BriefingSummary, type SavedMemory } from "@/lib/memory";
import { AskReminder } from "./AskReminder";
import { MaaCity } from "./MaaCity";
import { Reminder } from "./Reminder";
import { Talk } from "./Talk";

type Phase = "resolving" | "preparing" | "ready" | "voice-error" | "error";

export function BeforeCall({ memories }: { memories: SavedMemory[] }) {
  const memory = memories[0];
  const [mounted, setMounted] = useState(false);
  const [language, setLanguage] = useState<LanguageCode>(memory.language);
  const [phone, setPhone] = useState("");
  const [phase, setPhase] = useState<Phase>("resolving");
  const [briefing, setBriefing] = useState<BriefingSummary | null>(null);
  const [message, setMessage] = useState("");
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState("");
  const [audioAttempt, setAudioAttempt] = useState(0);
  const [talk, setTalk] = useState<{ opening: "briefing" | "listen"; memoryId: string } | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const runRef = useRef(0);
  const preparedRef = useRef(new Map<string, BriefingSummary>());
  const autoPlayRef = useRef(false);

  useEffect(() => {
    const storedLanguage = readBriefingLanguage();
    if (storedLanguage) setLanguage(storedLanguage);
    setPhone(readPhone());
    const params = new URLSearchParams(window.location.search);
    // Notifications open "?talk=<memory>"; older calendar entries use "?play=latest".
    const talkAbout = params.get("talk");
    if (talkAbout || params.get("play") === "latest") {
      if (talkAbout) {
        const found = memories.find((item) => item.id === talkAbout) ?? memory;
        setTalk({ opening: "briefing", memoryId: found.id });
      } else autoPlayRef.current = true;
      params.delete("play");
      params.delete("talk");
      const query = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
    }
    setMounted(true);
    return () => {
      runRef.current++;
    };
    // Runs once: the parent mounts a new card when the latest memory changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runPrepare = useCallback(async (memoryId: string, targetLanguage: LanguageCode, token: number) => {
    const key = `${memoryId}:${targetLanguage}`;
    setPhase("preparing");
    setMessage("");
    setAudioError("");
    setPlaying(false);
    setAudioAttempt(0);
    setBriefing((current) => (current && current.language === targetLanguage ? current : null));
    try {
      const result = await prepareBriefing(memoryId, targetLanguage);
      if (runRef.current !== token) return;
      preparedRef.current.set(key, result.briefing);
      setBriefing(result.briefing);
      if (result.voiceError || !result.briefing.hasAudio) {
        setPhase("voice-error");
        setMessage(result.voiceError ?? "The voice isn't ready yet.");
      } else {
        setPhase("ready");
        setMessage("");
      }
    } catch (reason) {
      if (runRef.current !== token) return;
      setPhase("error");
      setMessage(reason instanceof Error ? reason.message : "This briefing couldn't be prepared. Try again.");
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const token = ++runRef.current;
    setPlaying(false);
    setAudioError("");
    setAudioAttempt(0);

    const key = `${memory.id}:${language}`;
    const saved = memory.briefings.find((item) => item.language === language);
    // The server rewrites a briefing whose "today" or "coming up" is out of date.
    const fresh = saved && !isBriefingStale(saved, memory.events, todayInIndia()) ? saved : null;
    const cached = preparedRef.current.get(key) ?? fresh;
    if (cached) {
      preparedRef.current.set(key, cached);
      setBriefing(cached);
      if (cached.hasAudio) {
        setPhase("ready");
        setMessage("");
      } else {
        setPhase("voice-error");
        setMessage("The voice isn't ready yet.");
      }
      return;
    }
    void runPrepare(memory.id, language, token);
  }, [mounted, memory.id, language, memory.briefings, memory.events, runPrepare]);

  function retryPrepare() {
    const token = ++runRef.current;
    void runPrepare(memory.id, language, token);
  }

  function chooseLanguage(next: LanguageCode) {
    setLanguage(next);
    storeBriefingLanguage(next);
  }

  function changePhone(next: string) {
    setPhone(next);
    storePhone(next);
  }

  async function playBriefing() {
    const audio = audioRef.current;
    if (!audio) return;
    setAudioError("");
    try {
      audio.currentTime = 0;
      await audio.play();
    } catch {
      setAudioError("Couldn't play the briefing. Tap the audio player to play it.");
    }
  }

  function reloadAudio() {
    setAudioError("");
    setAudioAttempt((value) => value + 1);
  }

  const today = todayInIndia();
  const nextEvent = memory.events
    .filter((event) => event.date !== null && event.date >= today)
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const validPhone = isValidPhone(phone);
  const showText = briefing !== null && briefing.language === language;
  const ready = phase === "ready" && showText && briefing !== null && briefing.hasAudio;

  useEffect(() => {
    if (!ready || !autoPlayRef.current) return;
    autoPlayRef.current = false;
    const audio = audioRef.current;
    if (!audio) return;
    void audio.play().catch(() => {
      // Browsers may block autoplay after a reminder opens the app; the
      // Remind me now button is still right there.
    });
  }, [ready]);

  return (
    <section className="before-call" aria-labelledby="before-call-title">
      <div className="before-call-head">
        <h2 id="before-call-title" tabIndex={-1}>
          Before you call
        </h2>
        <p className="voice-caption">AI-generated voice</p>
      </div>

      <fieldset className="languages briefing-languages">
        <legend>Briefing language</legend>
        {LANGUAGES.map(({ code, label, native }) => (
          <label key={code}>
            <input
              type="radio"
              name="briefing-language"
              value={code}
              checked={language === code}
              onChange={() => chooseLanguage(code)}
            />
            <span lang={code}>{native}</span>
            {native !== label && <span className="visually-hidden">{label}</span>}
          </label>
        ))}
      </fieldset>

      {showText && (
        <p className="briefing-text" lang={briefing.language}>
          {stripBriefingTags(briefing.text)}
        </p>
      )}

      {phase === "resolving" && (
        <p className="briefing-status" role="status">
          Checking your briefing&hellip;
        </p>
      )}

      {phase === "preparing" && (
        <p className="briefing-status" role="status">
          Preparing your voice briefing&hellip;
        </p>
      )}

      {phase === "voice-error" && (
        <div className="briefing-problem" role="alert">
          <p>{message || "The voice isn't ready yet."}</p>
          <button type="button" className="plain" onClick={retryPrepare}>
            Try again
          </button>
        </div>
      )}

      {phase === "error" && (
        <div className="briefing-problem" role="alert">
          <p>{message}</p>
          <button type="button" className="plain" onClick={retryPrepare}>
            Try again
          </button>
        </div>
      )}

      {ready && briefing && (
        <div className="briefing-player">
          <button type="button" className="primary remind-button" onClick={() => void playBriefing()}>
            {playing ? "Playing briefing\u2026" : "Remind me now"}
          </button>
          <audio
            key={`${memory.id}:${language}:${audioAttempt}`}
            ref={audioRef}
            className="briefing-audio"
            controls
            preload="metadata"
            src={`${briefingAudioUrl(memory.id, language)}&take=${audioAttempt}`}
            aria-label="Voice briefing"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => {
              setPlaying(false);
              setAudioError("The briefing audio couldn't be loaded. Try again.");
            }}
          />
          {audioError && (
            <div className="briefing-problem" role="alert">
              <p>{audioError}</p>
              <button type="button" className="plain" onClick={reloadAudio}>
                Reload voice
              </button>
            </div>
          )}
        </div>
      )}

      <div className="talk-invite">
        <button
          type="button"
          className="primary"
          onClick={() => {
            audioRef.current?.pause();
            setTalk({ opening: "listen", memoryId: memory.id });
          }}
        >
          Talk to Call Maa
        </button>
        <p>Ask out loud what happened, or what to talk about. It answers in voice.</p>
      </div>

      {nextEvent && (
        <div className="next-event">
          <p>
            Coming up: <strong>{nextEvent.type}</strong>, {readableDate(nextEvent.date!)}
          </p>
          <AskReminder event={nextEvent} />
        </div>
      )}

      <MaaCity />

      <div className="call-row">
        <div className="phone-block">
          <label className="field phone-field">
            <span>Maa&rsquo;s phone number</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+91 98765 43210"
              maxLength={24}
              value={phone}
              onChange={(event) => changePhone(event.target.value)}
            />
          </label>
          <p className="field-hint">
            {validPhone
              ? "Saved only on this device."
              : "Use 10 to 15 digits, with +country code if needed. Saved only on this device."}
          </p>
        </div>
        {validPhone ? (
          <a className="primary call-button" href={telHref(phone)} onClick={noteCall}>
            Call Maa
          </a>
        ) : (
          <button type="button" className="primary call-button" disabled>
            Call Maa
          </button>
        )}
      </div>

      <Reminder memories={memories} language={language} />

      {talk && (
        <Talk
          memoryId={talk.memoryId}
          opening={talk.opening}
          language={language}
          phone={phone}
          onClose={() => setTalk(null)}
        />
      )}
    </section>
  );
}
