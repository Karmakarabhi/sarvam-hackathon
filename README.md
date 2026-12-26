# Call Maa

Remember what your family told you, so the next call starts in the right place.

Call Maa is being built for the Sarvam Year-End Hackathon, in the Call Family More track.

## What works today

- Record a recap, or choose a voice note of up to 3 minutes.
- Read it back in Bengali, Hindi or English, including mixed speech such as Bengali with English words.
- Fix anything misheard, then tap **Remember this** to pull out people, events with dates, and questions for the next call. Each point shows the words it came from.
- Check, edit or remove any point before saving. Saved memories and the people you have mentioned appear below, and you can delete a memory at any time.

Next: a short spoken briefing before each call, with a one-tap "Call Maa" button.

## How it uses Sarvam

**Saaras v4** (speech to text) writes down the audio. The instant API accepts up to 30 seconds per request, so the browser splits longer audio at quiet moments and joins the results.

**Sarvam 105B** (chat) reads the transcript and returns people (name, relationship), events (type, date, person) and follow-ups (question), each tied to the exact words it came from. The server checks every quote and person name against the transcript and drops anything that isn't there. If the reply comes back unusable, the app asks again.

## Run it

You need Node.js 22.18 or newer and a [Sarvam API key](https://indus.sarvam.ai/key-management).

```bash
git clone https://github.com/Karmakarabhi/sarvam-hackathon.git
cd sarvam-hackathon
npm install
cp .env.example .env.local
```

Add your key to `.env.local`, then start the app:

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

Audio goes to Sarvam AI to be written down and isn't saved on the server. Transcripts and the memories you save stay in the local database until you delete them; deleting a memory removes its transcript, events and follow-ups together. The people directory keeps only names and relationships so the same person isn't asked about twice. Get your family's permission before using their voice, and never commit real recordings or the `data/` folder.
