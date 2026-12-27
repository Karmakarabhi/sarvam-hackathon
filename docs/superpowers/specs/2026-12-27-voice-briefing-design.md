# Call Maa: voice briefing and Call Maa button

27 December 2026 — design for the 27 Dec milestone in `call-maa-prd.md`.

## Intent and why

Before calling Maa, the user (a child living away from an elderly parent) should hear a
short, warm spoken briefing built from the latest saved memory, with the same words on
screen, and then reach the phone dialler in one tap.

The early-access TTS model is slow and its access ends on 30 Dec, and judges may open the
app after that. So each briefing must be written and spoken ahead of time when a memory is
saved, then stored with that memory. A failed generation must never lose a memory or block
saving. The briefing must say only what the family actually said, give no medical advice,
keep a calm tone for health news, and make clear the voice is AI-generated.

## Goals

- When a memory is saved, prepare a briefing of about 20 seconds: a script from Sarvam 105B
  and speech from Sarvam's latest (early-access) TTS model, in a chosen briefing language
  (Bengali by default; Hindi and English selectable).
- Store the script and audio clip per memory and language in SQLite, deleted with the
  memory and carried inside the existing Vercel Blob database snapshot.
- Show a "Before you call" panel for the latest saved memory with the briefing text,
  **Remind me now** playback, **Call Maa** (`tel:`) using a number saved on the device, and
  an "AI-generated voice" caption.
- If early-access TTS fails for any reason, automatically use public Bulbul without tags.
  Playback always uses the stored clip and never waits on a live TTS call.
- Keep the early-access model ID and voice IDs only in private environment variables.

## Non-goals

- Scheduled reminders or notifications at call time; that is a later step.
- "Who is this?", people map changes, or carrying unanswered questions between briefings.
- Editing a saved briefing, briefing history beyond the existing memory list, or deleting a
  single briefing separately from its memory.
- Storing Maa's phone number on the server, login, or sharing across devices.
- Server-side in-flight/failed job tracking for briefings; mechanical fact verification of
  the script beyond the prompt rules and the already source-checked memory.
- New languages beyond Bengali, Hindi and English, or TTS providers beyond the configured
  early-access model and public Bulbul fallback.
- Visual redesign; keep the existing lal-paar sari red border, Anek fonts and plain CSS.

## Anti-goals (must not happen)

- Saving a memory fails or waits on briefing generation / TTS.
- The briefing invents a fact, gives medical advice, or reads an unsupported tag aloud.
- The early-access model ID or voice IDs appear in code, docs, commits, UI, logs,
  screenshots, built assets or the demo video.
- Maa's phone number is sent to the server.
- **Remind me now** calls TTS at play time or fails because TTS is slow/unavailable.
- Existing transcription, extraction, save, delete and tests stop working.

## Constraints

- Next.js 16.5.3 App Router, TypeScript strict, `node:sqlite` on Node 22.18+, plain CSS.
- Vercel Functions with Fluid compute: Hobby default/max 300 s; set the briefing route
  `maxDuration = 300` (worst case: 3 script attempts ~46 s + 90 s primary TTS + 30 s
  fallback = ~166 s, plus snapshot load/save time).
- Existing storage pattern: local SQLite file; on Vercel (`lib/server-store.ts`) each request
  loads the database file from a private Vercel Blob snapshot and writes changes back.
- Sarvam 105B chat completions: same API/pattern as memory extraction
  (`sarvam-105b-conversations`, strict JSON schema, up to 3 attempts).
- Sarvam TTS: `POST https://api.sarvam.ai/text-to-speech`, header `api-subscription-key`,
  JSON request with `text`, `language_code`, `model`, `speaker`, `speech_sample_rate`,
  `output_audio_codec`; response `{ request_id, audios: [base64], warnings? }`.
- Early-access TTS limits: 500 characters per request including tags; allow 90 s per call;
  MP3 or WAV response; tags are allowed and must be used lightly; Bengali text in Bengali
  script; dates written in words ("3 November"); calm tone for health updates. Access ends
  30 Dec.
- Public fallback: `bulbul:v3`, 16 kHz mono MP3/WAV, tags stripped, no early-access voice
  IDs. 30 s timeout.
- Briefing languages: `bn-IN` (default), `hi-IN`, `en-IN`, independent of recap language.
- Token budget/credits: once a script is stored it is reused for any retry; audio is cached
  after the first success. Occasional duplicate calls from a reload during an in-flight
  generation are acceptable (no server-side in-flight lock).
- Log only HTTP status, error code, `request_id`, warnings count/content; never log
  transcript, briefing text, API key, model ID or voice ID.

## Approaches considered

**A. Per-memory briefing prepared right after save, stored in SQLite — chosen.**

- Save stays as it is. The client then calls a new briefing route, which writes the script
  with 105B and the clip with early-access TTS (falling back to public Bulbul), and stores
  both beside the memory. The UI shows progress, then text and play/call controls, with
  Retry on failure.
- Trade-off: more pieces (one table, one route file with GET + POST, one UI component, a
  TTS module). In return, saving never blocks on TTS, playback is instant, retries are
  isolated, and the PRD's ahead-of-time storage is met.

**B. Generate inside `POST /api/memories` — rejected.**

- Simplest round trip, but Save would wait on a 90 s TTS call and could fail even though the
  reviewed memory is valid. Risks serverless timeouts and a worse demo.

**C. Generate on first tap of Remind me now — rejected.**

- Contradicts "create the clip when a memory is saved, and store it"; the first tap would
  wait on slow TTS and would depend on access that ends on 30 Dec.

**Clip storage: SQLite BLOB in the same database — chosen.**

- It travels inside the existing Vercel Blob snapshot, works locally without new services,
  and deleting a memory cascades to its clips. A separate Blob store or local filesystem
  would add another service/local parity problem for little benefit at these sizes
  (one MP3 per briefing, roughly 100–350 KB for 20 s).

## Decisions (the how)

### Data model and store

Add a `briefings` table to `lib/store.ts`:

```sql
CREATE TABLE IF NOT EXISTS briefings (
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  language TEXT NOT NULL,
  text TEXT NOT NULL,
  audio BLOB,
  audio_mime TEXT,
  created_at TEXT NOT NULL,
  audio_created_at TEXT,
  PRIMARY KEY (session_id, language)
);
```

- Types in `lib/memory.ts`:
  - `BriefingSummary = { language: LanguageCode; text: string; createdAt: string;
    hasAudio: boolean }`.
  - `SavedMemory` gains `briefings: BriefingSummary[]`, populated newest-first or by
    language order; it never includes audio bytes.
- `MemoryStore` additions:
  - `saveBriefingScript(sessionId, { language, text }): BriefingSummary` — upsert; sets
    `created_at`, clears any existing audio columns for that memory/language. Throws if the
    session does not exist (FK).
  - `saveBriefingAudio(sessionId, language, { audio, mimeType }): BriefingSummary` —
    updates the existing script row with bytes, MIME and `audio_created_at`; throws if no
    script row exists.
  - `getBriefingAudio(sessionId, language): { audio: Uint8Array; mimeType: string } | null`.
- `hydrate` / `listMemories` read briefing metadata with a separate query that selects
  `language, text, created_at, audio IS NOT NULL AS has_audio` — never the BLOB.
- Deleting a session removes briefings through the existing foreign key with
  `PRAGMA foreign_keys = ON` (already set in `openStore`).
- `lib/server-store.ts` needs no structural change: temp-file SQLite picks up the new table,
  and each snapshot carries the clips.

### Briefing script (Sarvam 105B)

New pure module `lib/briefing.ts` (no secret values):

- `buildBriefingMessages({ memory, briefingLanguage, today })` returning chat messages.
  Input is the saved memory only: transcript, events (type, date, dateText, person, quote),
  follow-ups (question, person, quote), today's date in India. People not present in those
  fields are not added.
- System rules:
  - Write 2–3 short sentences for speaking, about 15–20 s, at most 500 characters
    including tags. Mention at most three things, most important first.
  - Use ONLY facts in the saved memory. Never add facts, diagnoses or medical advice. If
    something is unclear, ask Maa or the doctor rather than guessing. Gentle friend tone.
  - Write in the requested language's own script (Bengali in Bengali script, Hindi in
    Devanagari, English in Latin). Keep names as they occur. Dates in words like
    "3 November". No markdown, lists, URLs or emoji.
  - Ask for plain text only: no tags or markup written by the model. A separate JSON field
    `tone` is `"happy"` only when the saved memory clearly has good news (for example a
    report is normal or someone is feeling better), otherwise `"neutral"`; health updates,
    tests, medicines, symptoms, plans and unclear news use `"neutral"` so they stay calm.
- JSON schema: strict object with `briefing: string` and `tone: "neutral" | "happy"`;
  response parsed with the same fence/prose cleanup as extraction (`parseExtraction`
  style) and validated.
- `parseBriefing` strips any tags the model wrote anyway, then prepends `<happy>` at the
  start only when `tone` is `"happy"` (so at most one gentle tag, only for clearly good
  news).
- `validateBriefingText(raw, language)` (name may vary):
  - Trim/collapse newlines and repeated spaces.
  - Remove any `<...>` or `[...]` token except the app-added `<happy>`; keep normal prose
    punctuation.
  - Reject if nothing but tags/punctuation remains.
  - Require letters in the target script: Bengali must contain at least one Bengali letter
    (U+0980–U+09FF), Hindi at least one Devanagari letter (U+0900–U+097F), English at least
    one Latin letter. Mixed English names/words inside Bengali or Hindi are allowed; a
    wrong-script reply is rejected and retried.
  - Enforce ≤ 500 characters (count Unicode code points, as existing `cleanText` does). If
    over, trim at the last sentence end (`.`, `!`, `?`, `।`) or whitespace within 500; if
    still empty, reject.
  - `stripBriefingTags(text)` removes all tags and collapses spaces for the public
    fallback and is exported for tests.
- Grounding is prompt-enforced: the input is the already source-checked saved memory (every
  event/follow-up quote is verified against the transcript) and the prompt forbids outside
  facts and medical advice. There is no separate mechanical fact checker in this
  milestone; the generated script is shown to the user on screen.
- Server call (`lib/briefing-server.ts` or in route): same chat endpoint/model/flags as
  extraction, temperature ~0.2, max tokens ~800; up to 3 attempts on timeout/network/429/
  5xx or invalid script. Log only status/code/request_id, never the script or transcript.
- On final failure: return 502 `{ error }`; do not store a row.

### Speech (early-access TTS and public fallback)

New server-only module `lib/speech.ts`:

- Config is read at call time from environment:
  - `SARVAM_TTS_MODEL` — early-access model ID.
  - `SARVAM_TTS_VOICE_BN`, `SARVAM_TTS_VOICE_HI`, `SARVAM_TTS_VOICE_EN` — early-access
    voice IDs per briefing language.
  - Values live only in `.env.local` (gitignored) and Vercel project env variables; the
    repo contains only the variable names.
- `synthesizeBriefing({ text, language, fetchImpl?, env? })`:
  1. If `SARVAM_TTS_MODEL` and the matching voice variable are non-empty, call
     `POST /text-to-speech` with that model and voice, `language_code = language`,
     `speech_sample_rate: 16000`, `output_audio_codec: "mp3"`, 90 s `AbortSignal.timeout`.
     On success decode `audios[0]` base64, return `{ audio, mimeType: "audio/mpeg" }`. Log
     `request_id` and any `warnings` (not text/model/voice).
  2. On ANY error (non-2xx, timeout, network, invalid/empty audio, or missing config),
     strip tags from the text and call public Bulbul (`bulbul:v3`, public speaker `ishita`,
     `language_code`, 16 kHz, MP3, 30 s timeout). Return the audio. Log only status/code.
  3. If fallback also fails, throw a `BriefingVoiceError` with a friendly message.
- No retry of primary before fallback (matches PRD's "on any error ... switch to public
  Bulbul without tags" and keeps worst-case time bounded).
- The primary/failed attempt's model or speaker is never included in errors returned to the
  client or logs. Fake IDs in unit tests must be obviously dummy strings, never the real
  values.
- Verify the exact early-access request works with the configured env (Bengali, Hindi and
  English texts) and that the public fallback returns MP3 with the same request/response
  shape before shipping.

### API routes

New `app/api/memories/[id]/briefing/route.ts`, `export const maxDuration = 300`.

`POST` body `{ language }`:

1. Validate language with `isLanguageCode` (400 if invalid).
2. Read the memory. 404 `{ error: "That memory no longer exists." }` if missing.
3. If the memory already has a briefing for that language with `hasAudio`, return 200
   `{ briefing }` immediately (idempotent cache; no Sarvam call).
4. If the memory has no briefing text for that language:
   - Require `SARVAM_API_KEY` (500 friendly error if missing).
   - Generate and validate the script (105B, up to 3 attempts).
   - Store it with `saveBriefingScript`. If the memory vanished concurrently, return 404.
5. Call `synthesizeBriefing` with the stored text and language.
6. On audio success: store with `saveBriefingAudio`; return 200 `{ briefing }` where
   `briefing.hasAudio` is true.
7. On voice failure: return 200 `{ briefing, voiceError: "The voice couldn't be prepared
   right now. Try again." }` with `hasAudio: false` (script stays stored; Retry reuses it).
8. On script failure: return 502 `{ error: "The briefing couldn't be written right now. Try
   again." }`.

Use `readMemoryStore` for reads and `updateMemoryStore` for each write so Vercel Blob
persistence keeps working. Logs include status/error code/request_id only. The route keeps
no in-flight lock: a client retry while a first call is still running may synthesize twice,
but once a row has audio every later POST returns the cached briefing without calling
Sarvam. A failed voice attempt keeps the stored script, so retries skip the 105B call.

`GET` query `language`:

- Validate language (400 JSON).
- Look up audio with `getBriefingAudio`. If absent, 404 JSON
  `{ error: "No voice briefing has been prepared yet." }`.
- Return binary audio with stored `Content-Type`, `Content-Length`,
  `Cache-Control: no-store`.

`GET /api/memories` already returns `SavedMemory[]`; it now includes `briefings` summaries
(no bytes) without extra endpoints.

### Client and UI

- New `lib/briefing-client.ts`: `prepareBriefing(memoryId, language)` (POST), a function to
  build the audio URL, `loadBriefingLanguage()` / `saveBriefingLanguage()` (localStorage key
  `call-maa:briefing-language`, validate against the three codes, default `bn-IN`), and
  phone helpers for localStorage `call-maa:maa-phone`:
  - `sanitizePhone`, `isValidPhone` (digits with optional leading `+`, 10–15 digits after
    stripping spaces, `-`, `(`, `)`), `telHref(phone)`.
- New client component `components/BeforeCall.tsx` (or inside SavedMemories if small),
  rendered from `SavedMemories.tsx` for the latest memory only (first item; API already
  sorts newest first), above the people map and memory list. Text sketch:

```text
What we remember
Saved from your recaps. Delete anything you don't want kept.

  Before you call                                   AI-generated voice
  Briefing language:   বাংলা    हिन्दी    English

  মায়ের আজ সকালে রক্ত পরীক্ষা হয়েছে। ডাক্তার সেন বলেছেন রিপোর্ট কাল আসবে।
  জিজ্ঞেস করুন, পরীক্ষাটা কেমন হলো।

  [ Remind me now ]    [ Call Maa ]
  [audio controls  ▶ ──────────── 0:18]

  Maa's phone number  [ +91 ... ]   Saved only on this device.

  People: ...
  [memory cards as today]
```

- Language selector reuses `.languages` styling with legend "Briefing language"; default
  Bengali; persisted in localStorage.
- Behaviour keyed by `(latestMemory.id, language)`:
  - If the memory's `briefings` includes that language with `hasAudio: true`, show text and
    audio directly from the stored summary/URL; no POST.
  - If the summary includes that language's text with `hasAudio: false`, show the text and
    "The voice isn't ready yet." with **Try again**; do not auto-POST on load, so a failed
    voice isn't retried on every reload.
  - If there is no briefing for that language yet, show "Preparing your voice briefing…"
    (`role="status"`) and call `prepareBriefing` once for that page load; guard against
    duplicate in-flight calls and ignore stale responses when language/memory changes or
    the component unmounts. A reload during that first call may start one more attempt.
  - On `{ briefing, voiceError }`: show the text and the voice error with **Try again**
    (POST again; server reuses the saved script, so only TTS retries).
  - On request error: show the error and **Try again**.
  - When audio is ready, render the stored text with any `<happy>` tag stripped so the words
    match what is spoken, with `lang={briefing.language}` and a visible
    `<audio controls src={audioUrl} preload="metadata" aria-label="Voice briefing">`, plus
    a primary **Remind me now** button that calls `audio.play()`; button label becomes
    "Playing briefing…" while playing (play/pause/ended events). Show an inline error with
    retry if the audio element fails to load.
  - Phone field: a labeled `type="tel"` input saved to localStorage on change (never sent
    to server). **Call Maa** is `<a className="primary" href={telHref(phone)}>Call Maa</a>`
    when the number is valid; otherwise a disabled button plus hint "Add Maa's number to
    call." One tap on mobile opens the dialler.
  - Caption "AI-generated voice" is always visible beside the briefing controls. (Decision:
    visible caption, not spoken, to keep the briefing warm; user can ask to change.)
- Update the existing saved-note/refresh flow so after saving, `savedVersion` reload triggers
  the list, and the new latest memory's panel auto-prepares. Save flow itself is unchanged.
- CSS in `app/globals.css`: `.before-call` white card matching `.memory` with an accent
  left border or top row; `.briefing-text` readable Bengali size/line-height; `.briefing-actions`,
  `.voice-caption`, `.briefing-status`, `.phone-field`, `.briefing-audio` width; wrap on
  mobile; retain visible focus rings and reduced-motion behaviour. Existing typography and
  colors only.
- Accessibility: status/error announced (`role="status"`/`"alert"`), buttons disabled while
  preparing, audio label, text `lang` attribute.

### Privacy and confidentiality

- No model ID or voice ID values in source, tests, docs, README, commit messages, UI,
  screenshots, demo video or logs. All early-access values come from env; only variable
  names appear in the repo (`.env.example` and README setup note).
- Log only status, error code, request_id and warnings. Never log transcript, script, API
  key, model ID or voice ID.
- Maa's phone number lives only in browser localStorage (per device), never sent to the
  server.
- Generated audio comes from the saved memory; no raw audio is stored server-side beyond
  the browser's own recording. Deleting a memory deletes its script and clip with it.
- In public copy/UI call the early-access model "Sarvam's latest TTS model". Bulbul is the
  public fallback.

### Config, environment and deployment

- `.env.example`: add blank optional entries with comments for `SARVAM_TTS_MODEL`,
  `SARVAM_TTS_VOICE_BN`, `SARVAM_TTS_VOICE_HI`, `SARVAM_TTS_VOICE_EN` ("optional: early-access
  TTS model and per-language voice IDs; set privately, never commit; without them the app
  uses public Bulbul"). Do not put real values or the model brand/ID in the repo.
- Source of values: the early-access model ID and candidate voice IDs come from the
  early-access material the user shared and the documented v4 voice catalog. The builder
  writes them directly into gitignored `.env.local` and Vercel env for Production and
  Preview without printing them (pipe from `.env.local`), and never into the repo.
- Voice choice: default to a native Bengali voice for `SARVAM_TTS_VOICE_BN`. Before final
  deployment, generate short Bengali briefing samples with the native voice and with
  Hindi/English companion voices and let the user choose by ear; if they have no
  preference, keep the native Bengali voice. Hindi and English briefings use their matched
  env voices.
- Update `README.md` "What works today" and "How it uses Sarvam" to describe the voice
  briefing, the "Remind me now" and "Call Maa" controls, the AI-voice caption, and the
  public Bulbul fallback, without model IDs/voice IDs.
- Deploy with `vercel deploy --prod --yes` after tests/typecheck/build and verify on
  `https://callmaa.karmakarabhi.in`.

## What's left to the builder (implementation order)

1. `lib/memory.ts` types; `lib/store.ts` table + methods + hydration; add store tests for
   save script/audio, list summaries without audio, clear audio on script rewrite, cascade
   delete, persistence after reopen.
2. `lib/briefing.ts` prompt + tag/validation utilities; `test/briefing.test.ts` for messages,
   allowed/disallowed tags, target-script checks, empty/oversize handling, code points, tag
   stripping.
3. `lib/speech.ts` primary/fallback provider with injectable `fetch`/env; tests for primary
   success, primary failure → fallback with tags stripped, missing env → fallback, both
   fail → friendly error, request shape (16 kHz MP3, language, timeout config). Verify public
   fallback MP3 with a live call.
4. `lib/briefing-server.ts` 105B script generation with retries and validation; test the
   parser separately (no live calls in unit tests).
5. `app/api/memories/[id]/briefing/route.ts` GET/POST, `maxDuration = 180`; wire through
   `readMemoryStore`/`updateMemoryStore`; error and partial-voice paths.
6. `lib/briefing-client.ts`, `components/BeforeCall.tsx` (or inline in `SavedMemories.tsx`),
   integration into `SavedMemories.tsx`, CSS in `globals.css`, saved-version refresh flow.
7. Set private env locally and on Vercel, audition voices, update README and `.env.example`.
8. Run `npm test`, `npm run typecheck`, `npm run build`; test the live app end to end,
   including fallback forced by temporarily unsetting the private model env locally,
   language switch/caching, delete cascade, and secret-leak grep. Commit daily (no secrets),
   deploy, verify on the custom domain, clean temp artifacts and local demo data.

## Done when

- Saving a recap in the app leads to a "Before you call" panel with a ~15–20 s briefing in
  the selected language (Bengali default): script text on screen, audio clip ready, visible
  "AI-generated voice" caption.
- **Remind me now** plays the stored clip instantly (no TTS request at play time) and
  **Call Maa** opens the phone dialler with the number saved on the device.
- Switching briefing language to Hindi or English prepares and caches a briefing in that
  language; switching back reuses the Bengali clip without a new Sarvam call.
- When early-access TTS fails, a public Bulbul clip without tags is generated and plays;
  when both fail, the script text remains visible with a working **Try again**; saving a
  memory never waits on or fails because of briefing generation.
- Deleting a memory removes its briefings (audio GET returns 404, rows gone).
- `npm test` (existing + new), `npm run typecheck` and `npm run build` pass; the deployed
  app on the custom domain passes the same checks.
- No early-access model ID or voice ID appears in the repo, logs, UI, screenshots or demo;
  no phone number is stored server-side.

## Open points settled as calls

- Disclosure is a visible "AI-generated voice" caption rather than spoken words inside the
  briefing, to keep the 20 seconds warm; easy to change if the user prefers it spoken.
- One briefing panel for the latest memory (newest first), while every memory keeps its own
  per-language briefings stored; older memories' briefings are available through the API
  and will surface if they become latest again.
- Voice selection by ear is an execution step; the model/voice IDs remain env-only. The
  builder writes the model ID and voice IDs into local/Vercel env from the early-access
  material; the default primary Bengali voice is the native one.
- No server-side in-flight/failed job tracking: the script is reused after the first save,
  the client shows **Try again** when text exists without audio, and a reload during the
  first generation may duplicate one TTS call.
- Briefing route `maxDuration = 300` (Hobby's ceiling), covering 3 script attempts (15 s
  each), 90 s primary TTS and 30 s fallback plus snapshot I/O.
- Target-script validation only requires letters in the target script (English names/words
  allowed in Bengali/Hindi); grounding relies on the prompt and source-checked memory, not
  a mechanical fact checker.
