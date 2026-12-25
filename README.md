# Call Maa

Remember what your family told you, so the next call starts in the right place.

Call Maa is being built for the Sarvam Year-End Hackathon, in the Call Family More track.

## What works today

- Record a recap, or choose a voice note of up to 3 minutes.
- Read it back in Bengali, Hindi or English, including mixed speech such as Bengali with English words.
- Correct the text and copy it.

Next: saving events and people, then a short spoken briefing before each call.

## How it uses Sarvam

**Saaras v4** (speech to text) writes down the audio. The instant API accepts up to 30 seconds per request, so the browser splits longer audio at quiet moments and joins the results.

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

## Check it

```bash
npm test
npm run typecheck
npm run build
```

## Privacy

Audio goes to Sarvam AI to be written down. This app doesn't save audio or text. Get your family's permission before using their voice, and never commit real recordings.
