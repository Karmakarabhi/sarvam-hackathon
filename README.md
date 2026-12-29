# Call Maa

**Remember what your family told you, so the next call starts in the right place.**

Call Maa is a voice-first family memory. After a phone call, say what Maa told you in 20 seconds. Call Maa writes it down, pulls out the people, dated events and follow-up questions — each tied to the words it came from — and prepares a short spoken briefing for your next call, with one tap to call her.

Built for the **Sarvam Year-End Hackathon 2026 · Call Family More track**.

[**Live app**](https://callmaa.karmakarabhi.in) · [**81-second demo**](docs/demo.mp4)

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

**No recording to hand?** Open the app and tap **Try a sample**. It fills in a made-up recap in the chosen language and runs the real flow from there.

1. **Capture** — record a recap for up to 3 minutes, upload an audio file, or add a photo of an appointment slip or invitation. Choose Bengali, Hindi or English; mixed speech such as Bengali with English words is supported.
2. **Read it back** — Dictate writes down what you meant, so "Tuesday, no sorry, Wednesday" becomes "Wednesday", and it is given the names you have already saved. For a photo, Document AI finds the date, time, place and what to bring. Fix anything that isn't right.
3. **Extract** — Tap **Remember this**. Sarvam 105B returns people, events with dates and questions for the next call. Every point shows the exact transcript words behind it; edit or remove any point before saving.
4. **Who is this?** — After saving, the **People** map lists everyone mentioned. For a new name it asks **"Who is Mita?"** once and remembers the relationship (`neighbour`, `Maa's doctor`, …).
5. **Before you call** — Saving a memory automatically prepares a voice briefing of about 20 seconds:
   - Pick **বাংলা** (default), **हिन्दी** or **English**; each language is prepared once and kept with its memory.
   - **Remind me now** plays the stored clip instantly, with the same words shown on screen and an **AI-generated voice** label.
   - **Call Maa** opens the phone dialler with the number saved on this device.
   - **Talk to Call Maa** — ask out loud ("What should I ask Maa today?") and it answers in voice, then listens again. It answers only from your saved memories, says so when Maa hasn't mentioned something, and never gives medical advice. When nothing important is waiting, it suggests something easy to chat about.
   - **Notifications** — turn them on once and Call Maa tells you what to ask at about 7 pm on the day of each event, even when the app is closed. Tapping one opens the voice conversation. On iPhone, add Call Maa to the Home Screen first.
   - **Call reminder** — choose a time for a one-off notification, or use **Add to calendar** to download an `.ics` reminder with the app link.
   - **Remind me to ask** — for an event that is still to come, such as a blood test on Tuesday, downloads a calendar entry for 7 pm on that day. Once you add it to your calendar, the alert comes from your phone, so Call Maa does not need to be open.
   - Open questions from earlier recaps are carried into the latest briefing.
   - **After the call** — come back after tapping **Call Maa** and it asks once, "What did Maa say?". Answer in about 10 seconds and it saves by itself, with **Undo**. If you are still talking, tap **Still on the call** and it asks again later. Questions that Maa has now answered are closed, and you can also use **Mark as answered** or **Ask again**.
   - **From Maa's city** — choose her city to hear about dense fog, heavy rain, extreme heat or an earthquake there, so you can ask how things are. It never says she was affected.
6. **People and memories** — every saved memory stays below, with its transcript, events, follow-up questions and source quotes. Use **Edit memory** to edit the transcript, change or remove events and follow-ups in place; quotes are re-checked against the edited transcript and stale briefings are cleared automatically. Deleting a memory removes its transcript, events, follow-ups and briefings together.
7. **Installable** — a web app manifest, icons and service worker let Call Maa be added to a phone's home screen like an app.

![Checking extracted people and events against the transcript before saving](docs/screenshots/review.png)

## How it uses Sarvam

| Sarvam product | What it does in Call Maa |
|---|---|
| **Dictate** | Writes down recaps. It keeps the corrected day when someone changes their mind mid-sentence, and is given the family's saved names as vocabulary. The browser splits long clips at quiet pauses to fit the 30-second instant API limit, then joins the results. |
| **Saaras v4** (speech-to-text) | Hears questions to the voice assistant, where the fastest answer matters, and takes over recaps if Dictate is unavailable. Bengali, Hindi and English, including code-mixed speech. |
| **Document AI** (Extract) | Reads a photo or PDF of an appointment slip or invitation. Only the occasion, date, time, place, doctor and what to bring are requested, never results or diagnoses. |
| **Prism** (Decisions API) | Decides whether a new recap answers a question that was still open, with a probability. Below 0.7 the question stays open. |
| **Sarvam 105B** (chat completions) | Reads the transcript and extracts people (name, relationship), events (type, date, person) and follow-ups (question) through a strict JSON schema. It also writes the short spoken briefing and answers questions in the voice conversation. |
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
- **Voice briefings:** Bengali, Hindi and English. The first briefing follows the language of the recap, and you can switch at any time.

## How it is built

```text
Browser (Next.js App Router + React)
  │
  ├─ POST /api/transcribe ───────────► Dictate for recaps, Saaras v4 for questions
  ├─ POST /api/slip ─────────────────► Document AI – photo of a slip
  ├─ POST /api/extract ──────────────► Sarvam 105B – structured extraction
  ├─ POST /api/memories ─────────────► SQLite: memory, people, events, follow-ups
  │                                     → Prism: which open questions were answered
  ├─ PATCH /api/follow-ups/[id] ─────► mark a question answered or open
  ├─ PATCH /api/memories/[id] ───────► edit saved transcript/events/follow-ups (re-checks quotes)
  ├─ PATCH /api/people/[id] ─────────► "Who is this?" relationship
  ├─ POST /api/memories/[id]/briefing ► 105B script → early-access TTS (or Bulbul)
  │                                     → SQLite: briefing text + MP3
  ├─ GET  /api/memories/[id]/briefing ► stored MP3
  ├─ POST /api/talk ─────────────────► 105B answer from saved memories → voice
  ├─ GET/POST /api/city ─────────────► Open-Meteo weather + USGS earthquakes
  ├─ PUT  /api/push ─────────────────► reminders waiting to be sent
  ├─ POST /api/push/send ◄── hourly ── Vercel Schedules → browser push service
  └─ /manifest.webmanifest + /sw.js ─► installable PWA + reminder notifications
```

- **Stack:** Next.js 16.5 (App Router), React 19, TypeScript strict, plain CSS, Node's built-in `node:sqlite`.
- **Storage:** local SQLite at `data/call-maa.db`. On Vercel each browser gets its own private database snapshot in Vercel Blob, so visitors never see each other's memories. A random secret in a secure, HTTP-only cookie decides which snapshot a request can open. Deleting a memory cascades to its events, follow-ups and briefings.
- **Design:** Bengali/Devanagari typography (Anek Bangla, Anek Devanagari), a lal-paar sari red border and a teep-inspired record button.
- **Repository layout:**
  - `app/` — page and API route handlers
  - `components/` — recorder, extraction review, saved memories and the **Before you call** panel
  - `lib/` — extraction validation, briefing prompt/validation, TTS with fallback, SQLite store, Vercel Blob snapshot
  - `test/` — 125 unit tests for validation, quote matching, spoken dates, voice answers, notifications, calendar files, audio splitting, store/briefings, visitor privacy and TTS fallback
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
| `SARVAM_API_KEY` | Yes | Authenticates every Sarvam call. |
| `CALL_MAA_DB_PATH` | No | Where the SQLite database is kept (defaults to `data/call-maa.db`). |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | No | Key pair for notifications, made with `npx web-push generate-vapid-keys`. Without it, the calendar reminder still works. |
| `CRON_SECRET` | No | Random string of 16 or more characters. Vercel sends it when it calls `/api/push/send` once an hour from 7 am to 10 pm in India (see `vercel.json`), and nobody else can trigger it. |
| `SARVAM_TTS_MODEL` | No | Private early-access TTS model ID. Without it, briefings use public Bulbul. |
| `SARVAM_TTS_VOICE_BN` / `SARVAM_TTS_VOICE_HI` / `SARVAM_TTS_VOICE_EN` | No | Private early-access voice IDs for Bengali, Hindi and English briefings. |
| `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` | On Vercel only | Private Vercel Blob store used to persist each visitor's database snapshot. |

Never commit `.env.local` or real values for the optional TTS variables; `.env*` is gitignored.

### Deploying

The app is deployed on Vercel at [callmaa.karmakarabhi.in](https://callmaa.karmakarabhi.in). To run your own deployment:

1. Import the repository into Vercel and connect a **private Vercel Blob** store to the project (this provides `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`).
2. Add `SARVAM_API_KEY`, and optionally the `SARVAM_TTS_*` variables and the three notification variables, under Project Settings → Environment Variables.
3. Deploy, then add your custom domain if you have one.

## Verify it

```bash
npm test          # 125 tests: extraction grounding, spoken dates, voice answers, notifications, briefing validation, calendar files, audio splitting/WAV, store, visitor privacy, TTS fallback
npm run typecheck
npm run build
```

Covered behaviours include:

- Quotes are matched against the transcript with case, spacing, Indic vowel signs and zero-width joiners handled correctly.
- Unsupported items and model-guessed relationships are dropped; valid people are reused rather than duplicated.
- Event dates are worked out in code from the words that were said ("last Friday", "5 January", "মঙ্গলবার"), not taken on trust from the model. A vague phrase such as "next week" gets no date.
- A saved briefing is written again when its words go out of date, for example once a planned test has happened. The old clip stays until the new one is ready.
- Briefing scripts are checked for target script, length and safe tags; allowed tags are stripped for the Bulbul fallback.
- Early-access TTS failure automatically falls back to public Bulbul; a friendly error appears only if both fail.
- Signs of a possible emergency (chest pain, trouble breathing, unconsciousness, heavy bleeding) are found in code, not by a model. Call Maa then shows and says fixed words with the 112 and 108 numbers.
- After a death in the family it stops suggesting light topics. If Maa herself has died, it stops all reminders and suggestions to call her.
- A cancelled or moved plan is dropped from answers and reminders, and an event with no exact day is never spoken of as finished.
- Sending the same recap twice after a lost connection saves it once, and a recap that couldn't be saved after a call can be saved again without saying it again.
- If the weather or earthquake check fails, the app says so instead of reporting a quiet day.
- Editing a saved memory replaces its transcript/events/follow-ups atomically and clears stale briefings; deleting a memory cascades to its briefings and keeps the people directory.

## Privacy

Raw recordings are not saved on the server. Audio and photos are sent to Sarvam AI to be read, and Call Maa does not save them. Sarvam's documentation says Document AI may keep uploaded documents for up to 45 days. Saved text and the names in the people directory are sent to Sarvam AI to write and speak the briefing and to spell names correctly. Transcripts, memories and briefings (text and MP3) stay in the database until you delete them; deleting a memory removes its transcript, events, follow-ups and briefings together. The people directory keeps only names and relationships so the same person is not asked about twice. Use **Remove** beside a name to take it out of the directory; recaps that mention it stay as they are. On the live app there is no login: memories can be opened only from the browser that saved them, and clearing its cookies means losing access to them. If you turn on notifications, your browser's notification address and the short reminder text are stored privately until the reminder is sent, you turn notifications off, or you delete the memory. Maa's phone number and city are stored only in your browser's local storage. The city you search for goes to Open-Meteo, and its approximate position goes to Open-Meteo and the U.S. Geological Survey.

Get your family's permission before adding their voice. Never commit real recordings or the `data/` folder. The demo video uses synthetic audio.

## Data sources

- [Weather data by Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), summarised into short notes. The free service is for non-commercial use.
- Earthquakes from the [U.S. Geological Survey](https://earthquake.usgs.gov/). Place names from [GeoNames](https://www.geonames.org/).

## Roadmap

- WhatsApp voice notes and shared family groups.
- More of the languages Sarvam supports.
