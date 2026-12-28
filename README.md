# Call Maa

**Remember what your family told you, so the next call starts in the right place.**

Call Maa is a voice-first family memory. After a phone call, say what Maa told you in 20 seconds. Call Maa writes it down, pulls out the people, dated events and follow-up questions — each tied to the words it came from — and prepares a short spoken briefing for your next call, with one tap to call her.

Built for the **Sarvam Year-End Hackathon 2026 · Call Family More track**.

[**Live app**](https://callmaa.karmakarabhi.in) · [**18-second demo**](https://files.catbox.moe/d1zw8y.mp4)

![Call Maa's voice briefing with Remind me now, Call Maa, and the Who is this? people map](docs/screenshots/briefing.png)

## Why Call Maa

When an elderly parent falls ill and their child lives far away, the parent often sees the doctor alone. The child hears what happened on a phone call — and forgets the date, the new medicine or what to ask next. Patients immediately forget 40–80% of medical information they are given ([Kessels, 2003](https://pmc.ncbi.nlm.nih.gov/articles/PMC539473)), and in a 2025 Koch Bihar survey 52% of parents with migrant sons had nobody with them during acute illness ([IIPS, 2025](https://www.iipsindia.ac.in/sites/default/files/DakuaLhungdim_SonmigrationWellbeingOlderparents_BMC-Geriatrics25-690_Sept2025.pdf)).

Call Maa sits between one call and the next:

- **The parent installs nothing.** The child speaks in their own words, or uploads the voice note Maa sent.
- **Every remembered fact has a receipt.** Each extracted person, event and question is checked against a verbatim quote from the transcript; anything not grounded there is dropped.
- **You hear it, not just read it.** A ~20-second briefing is written and spoken ahead of time — with the same words on screen — so before the next call you can just tap **Remind me now** and listen.
- **Nothing worth asking is forgotten.** Open questions from earlier recaps are carried into the next briefing.
- **One tap to call.** Save Maa's number once in your browser and tap **Call Maa**.

## What works today

1. **Capture** — record a recap for up to 3 minutes or upload an audio file. Choose Bengali, Hindi or English; mixed speech such as Bengali with English words is supported.
2. **Read it back** — Saaras v4 transcribes the audio. Fix any misheard words in the transcript.
3. **Extract** — Tap **Remember this**. Sarvam 105B returns people, events with dates and questions for the next call. Every point shows the exact transcript words behind it; edit or remove any point before saving.
4. **Who is this?** — After saving, the **People** map lists everyone mentioned. For a new name it asks **"Who is Mita?"** once and remembers the relationship (`neighbour`, `Maa's doctor`, …).
5. **Before you call** — Saving a memory automatically prepares a voice briefing of about 20 seconds:
   - Pick **বাংলা** (default), **हिन्दी** or **English**; each language is prepared once and kept with its memory.
   - **Remind me now** plays the stored clip instantly, with the same words shown on screen and an **AI-generated voice** label.
   - **Call Maa** opens the phone dialler with the number saved on this device.
   - **Call reminder** — choose a time, allow notifications, and Call Maa shows a reminder while the app is open; tapping it opens the briefing and starts playback. **Add to calendar** downloads a ready-to-add `.ics` reminder with the app link.
   - Open questions from earlier recaps are carried into the latest briefing.
6. **People and memories** — every saved memory stays below, with its transcript, events, follow-up questions and source quotes. Use **Edit memory** to edit the transcript, change or remove events and follow-ups in place; quotes are re-checked against the edited transcript and stale briefings are cleared automatically. Deleting a memory removes its transcript, events, follow-ups and briefings together.
7. **Installable** — a web app manifest, icons and service worker let Call Maa be added to a phone's home screen like an app.

![Checking extracted people and events against the transcript before saving](docs/screenshots/review.png)

## How it uses Sarvam

| Sarvam product | What it does in Call Maa |
|---|---|
| **Saaras v4** (speech-to-text) | Turns a recording or uploaded audio file into a transcript in Bengali, Hindi or English, including code-mixed speech. The browser splits long clips at quiet pauses to fit the 30-second instant API limit, then joins the results. |
| **Sarvam 105B** (chat completions) | Reads the transcript and extracts people (name, relationship), events (type, date, person) and follow-ups (question) through a strict JSON schema. It also writes the short spoken briefing from the saved memory, plus any questions still open from earlier recaps. |
| **Sarvam's latest TTS model** (early access) | Speaks each briefing in the chosen language. Briefings are generated ahead of time when a memory is saved and stored as text and MP3 with that memory. The model and voice IDs are configured only through private environment variables, never committed or shown in the app. |
| **Bulbul** (public fallback) | If the early-access TTS model is not configured or fails for any reason, Bulbul speaks the same script with performance tags removed, so a memory still gets a voice briefing. |

**Safeguards in the briefing pipeline**

- Answers are limited to 500 characters (including any tone tag) and the early-access TTS request has a 90-second timeout.
- Health updates stay calm and neutral; the app adds a single optional `<happy>` tag only when the model marks the news as clearly good.
- Briefings are played from the stored clip, so playback never waits on text-to-speech and still works after early access ends.
- Every extracted item needs a verbatim source quote; quotes and person names are checked server-side against the transcript.
- API keys, model IDs and voice IDs live only in environment variables. Logs carry request IDs and status codes, never transcripts, scripts, keys or voice IDs.

## Languages

- **Recaps and transcripts:** Bengali, Hindi and English (code-mixed speech supported).
- **Voice briefings:** Bengali (default), Hindi and English, selectable per memory.

## How it is built

```text
Browser (Next.js App Router + React)
  │
  ├─ POST /api/transcribe ───────────► Saaras v4 speech-to-text
  ├─ POST /api/extract ──────────────► Sarvam 105B – structured extraction
  ├─ POST /api/memories ─────────────► SQLite: memory, people, events, follow-ups
  ├─ PATCH /api/memories/[id] ───────► edit saved transcript/events/follow-ups (re-checks quotes)
  ├─ PATCH /api/people/[id] ─────────► "Who is this?" relationship
  ├─ POST /api/memories/[id]/briefing ► 105B script → early-access TTS (or Bulbul)
  │                                     → SQLite: briefing text + MP3
  ├─ GET  /api/memories/[id]/briefing ► stored MP3
  └─ /manifest.webmanifest + /sw.js ─► installable PWA + reminder notifications
```

- **Stack:** Next.js 16.5 (App Router), React 19, TypeScript strict, plain CSS, Node's built-in `node:sqlite`.
- **Storage:** local SQLite at `data/call-maa.db`. On Vercel each browser gets its own private database snapshot in Vercel Blob, so visitors never see each other's memories. A random secret in a secure, HTTP-only cookie decides which snapshot a request can open. Deleting a memory cascades to its events, follow-ups and briefings.
- **Design:** Bengali/Devanagari typography (Anek Bangla, Anek Devanagari), a lal-paar sari red border and a teep-inspired record button.
- **Repository layout:**
  - `app/` — page and API route handlers
  - `components/` — recorder, extraction review, saved memories and the **Before you call** panel
  - `lib/` — extraction validation, briefing prompt/validation, TTS with fallback, SQLite store, Vercel Blob snapshot
  - `test/` — 50 unit tests for validation, quote matching, audio splitting, store/briefings, visitor privacy and TTS fallback
  - `docs/superpowers/specs/` — design notes
  - `sarvam-check.mjs` — minimal Sarvam SDK smoke check

## Run locally

**Requirements:** Node.js 22.18 or newer and a [Sarvam API key](https://indus.sarvam.ai/key-management).

```bash
git clone https://github.com/Karmakarabhi/sarvam-hackathon.git
cd sarvam-hackathon
npm install
cp .env.example .env.local
```

Open `.env.local` and add your key:

```dotenv
SARVAM_API_KEY=your_key_here
```

Then start the app:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), allow the microphone, or choose an audio file.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | Yes | Authenticates Saaras, Sarvam 105B and TTS calls. |
| `CALL_MAA_DB_PATH` | No | Where the SQLite database is kept (defaults to `data/call-maa.db`). |
| `SARVAM_TTS_MODEL` | No | Private early-access TTS model ID. Without it, briefings use public Bulbul. |
| `SARVAM_TTS_VOICE_BN` / `SARVAM_TTS_VOICE_HI` / `SARVAM_TTS_VOICE_EN` | No | Private early-access voice IDs for Bengali, Hindi and English briefings. |
| `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` | On Vercel only | Private Vercel Blob store used to persist each visitor's database snapshot. |

Never commit `.env.local` or real values for the optional TTS variables; `.env*` is gitignored.

### Deploying

The app is deployed on Vercel at [callmaa.karmakarabhi.in](https://callmaa.karmakarabhi.in). To run your own deployment:

1. Import the repository into Vercel and connect a **private Vercel Blob** store to the project (this provides `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`).
2. Add `SARVAM_API_KEY`, and optionally the `SARVAM_TTS_*` variables, under Project Settings → Environment Variables.
3. Deploy, then add your custom domain if you have one.

## Verify it

```bash
npm test          # 50 tests: extraction grounding, briefing validation, audio splitting/WAV, store, visitor privacy, TTS fallback
npm run typecheck
npm run build
```

Covered behaviours include:

- Quotes are matched against the transcript with case, spacing, Indic vowel signs and zero-width joiners handled correctly.
- Unsupported items and model-guessed relationships are dropped; valid people are reused rather than duplicated.
- Briefing scripts are checked for target script, length and safe tags; allowed tags are stripped for the Bulbul fallback.
- Early-access TTS failure automatically falls back to public Bulbul; a friendly error appears only if both fail.
- Editing a saved memory replaces its transcript/events/follow-ups atomically and clears stale briefings; deleting a memory cascades to its briefings and keeps the people directory.

## Privacy

Raw recordings are not saved on the server. Audio is sent to Sarvam AI to be transcribed, and saved text is sent to Sarvam AI to write and speak the briefing. Transcripts, memories and briefings (text and MP3) stay in the database until you delete them; deleting a memory removes its transcript, events, follow-ups and briefings together. The people directory keeps only names and relationships so the same person is not asked about twice. On the live app there is no login: memories can be opened only from the browser that saved them, and clearing its cookies means losing access to them. Maa's phone number is stored only in your browser's local storage, never on the server.

Get your family's permission before adding their voice. Never commit real recordings or the `data/` folder. The demo video uses synthetic audio.

## Roadmap

- A briefing-first home screen with a voice-assistant loop ("How did the call with Maa go?"), plus **Ask Call Maa** voice questions over saved memories.
- Web-push reminders that fire even when Call Maa is not open.
- Optional inputs: prescription photos via Document AI, WhatsApp voice notes, and shared family groups.
