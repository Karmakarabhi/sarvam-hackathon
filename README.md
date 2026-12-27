# Call Maa

Remember what your family told you, so the next call starts in the right place.

Call Maa is being built for the Sarvam Year-End Hackathon, in the Call Family More track.

[Watch the 18-second demo](https://files.catbox.moe/d1zw8y.mp4)

## What works today

- Record a recap, or choose a voice note of up to 3 minutes.
- Read it back in Bengali, Hindi or English, including mixed speech such as Bengali with English words.
- Fix anything misheard, then tap **Remember this** to pull out people, events with dates, and questions for the next call. Each point shows the words it came from.
- Check, edit or remove any point before saving. Saved memories and the people you have mentioned appear below, and you can delete a memory at any time.
- A simple **People** map lists everyone mentioned. For a new name it asks **"Who is this?"** once; the relationship is remembered for later recaps.
- Each saved recap gets a **Before you call** voice briefing of about 20 seconds with the same words on screen. Tap **Remind me now** to play it, or **Call Maa** to open your phone dialler with the number you saved on this device. The voice is marked as AI-generated.
- Open questions from earlier recaps are carried into the next voice briefing, so nothing worth asking is forgotten.
- Pick the briefing language: Bengali (default), Hindi or English. Each language is prepared once and kept with its memory; deleting a memory deletes its briefings too.

Next: asking who a new name is, and carrying unanswered questions into the next briefing.

## How it uses Sarvam

**Saaras v4** (speech to text) writes down the audio. The instant API accepts up to 30 seconds per request, so the browser splits longer audio at quiet moments and joins the results.

**Sarvam 105B** (chat) reads the transcript and returns people (name, relationship), events (type, date, person) and follow-ups (question), each tied to the exact words it came from. The server checks every quote and person name against the transcript and drops anything that isn't there. If the reply comes back unusable, the app asks again. It also writes the short spoken briefing from the saved memory (and carries over still-open questions from earlier recaps), using only what the family said.

**Sarvam's latest TTS model** (early access, configured through private environment variables) speaks the briefing; if it is not configured or fails, the app falls back to public **Bulbul** with performance tags removed. Briefings are generated ahead of time when a memory is saved, stored as text and MP3 with that memory, and played from the saved copy, so playback never waits on text-to-speech.

## Run it

You need Node.js 22.18 or newer and a [Sarvam API key](https://indus.sarvam.ai/key-management).

```bash
git clone https://github.com/Karmakarabhi/sarvam-hackathon.git
cd sarvam-hackathon
npm install
cp .env.example .env.local
```

Add your key to `.env.local`. Spoken briefings work with just that key using public Bulbul; to use the early-access TTS model, set the optional `SARVAM_TTS_*` variables listed in `.env.example` privately in `.env.local` (never commit their values). Then start the app:

```bash
npm run dev
```

Open http://localhost:3000 and allow the microphone.

Saved memories live in a local SQLite database at `data/call-maa.db`. Set `CALL_MAA_DB_PATH` to keep it somewhere else. On Vercel, where the filesystem is temporary, each request loads the database from a private Vercel Blob snapshot (`BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`) and writes changes back to it.

## Check it

```bash
npm test
npm run typecheck
npm run build
```

## Privacy

Audio goes to Sarvam AI to be written down, and the saved text is sent to Sarvam AI to write and speak the briefing; raw recordings are not saved on the server. Transcripts, memories and briefings (text and audio) stay in the local database until you delete them; deleting a memory removes its transcript, events, follow-ups and briefings together. The people directory keeps only names and relationships so the same person isn't asked about twice. Maa's phone number is kept only in your browser, not on the server. Get your family's permission before using their voice, and never commit real recordings, the `data/` folder or private model/voice values.
