# Call Maa: product requirements

25 December 2026

Call Maa is a family memory that briefs you by voice before each call. You share a voice note or speak a short recap, and at call time it tells you what happened and what is worth asking. "Call Maa" is a working name.

**Event:** Sarvam Year-End Hackathon, Call Family More track, solo entry. Submissions close at 12 AM IST on 30 December 2026, so 29 December is the last full day.

## Problem

When an elderly parent falls ill and their child lives far away, the parent often sees the doctor alone. The child learns what happened only from what the parent remembers and chooses to say on the phone.

| Evidence | Source |
|---|---|
| In acute sickness, 52% of parents with migrant sons had nobody with them, against 25% of parents whose sons had not migrated | [Koch Bihar, West Bengal, 2025](https://www.iipsindia.ac.in/sites/default/files/DakuaLhungdim_SonmigrationWellbeingOlderparents_BMC-Geriatrics25-690_Sept2025.pdf); 188 sickness cases in a survey of 495 parents |
| Patients immediately forget 40–80% of the medical information they are given | [Kessels, 2003](https://pmc.ncbi.nlm.nih.gov/articles/PMC539473); a review, not specific to India |
| Most parents interviewed preferred not to burden migrant children with their fears | [Kerala, 2025](https://www.mdpi.com/1660-4601/22/11/1745); 20 interviews |

**Not yet proven:** no study we found shows the whole chain, from a parent going alone to the child being misinformed. That link is our inference. Five short interviews with people living away from their parents should test it.

## Target user

- **Primary user:** aged 25–40, working in a city such as Bengaluru, with a parent aged 60 or over in West Bengal who has a long-term condition such as diabetes or high blood pressure.
- **Parent:** speaks Bengali, often mixed with English. The parent installs nothing and learns nothing new.

## How it works

1. **Capture.** After a call or voice note, the user uploads the audio or records a 20-second recap.
2. **Understand.** The app saves events, people and things to follow up.
3. **Ask once.** When a new name appears, it asks "Who is Mita di?" and remembers the answer.
4. **Brief.** At call time the user taps a notification and hears: "Maa's blood test was this morning and Mita di went with her. She was nervous, so maybe start with how it went."
5. **Call.** The user taps "Call Maa".

## Requirements

### Must have

| Feature | Done when |
|---|---|
| Audio capture | A user can record or upload Bengali or mixed Bengali-English audio and see the transcript |
| Memory extraction | Events, dates, people and follow-ups are saved, each linked to the words it came from |
| Correction | The user can edit or delete anything the app saved |
| Voice briefing | A briefing of about 20 seconds plays before the call, with the same content shown as text |
| Call button | One tap opens the phone dialler with the parent's number |
| Demo trigger | A "Remind me now" button plays the briefing without waiting for call time |

### Should have

- "Who is this?" question and a simple people map
- Unanswered questions carried over to the next briefing
- Hindi voice notes and briefings, tested to the same standard as Bengali

### Only if time remains

- Prescription photos, using Document AI
- WhatsApp input, starting from Sarvam's WhatsApp bot example
- Friend groups

### Not in this version

- Suggestions during a live call, because ordinary apps generally cannot access call audio
- Reading the phone's call list, because it holds no relationships and a web app cannot read it
- AI calling the parent, which [Saathi](https://github.com/23ME30056/saathi-voice-agent-SARVAM) and [Haal-Chaal](https://github.com/Poochi2011/haal-chaal) already do
- Login, and languages beyond Bengali, Hindi and English

## Rules for the briefing

- Say only what someone in the family actually said. Never invent a fact.
- Suggest gently, as a friend would, and mention at most three things.
- Never give medical advice. If something is unclear, suggest asking the parent or doctor.
- Tell the user that the voice is AI-generated.

## Sarvam models

| Model | Job |
|---|---|
| Saaras | Audio to text |
| Sarvam 105B | Extracts memories, then writes the briefing |
| Sarvam's latest TTS model (early access) | Speaks the briefing |

**What the early-access voice model means for the build**

- **Generate ahead of time.** The model is slow to respond, so create the clip when a memory is saved, and store it. Set the timeout to 90 seconds.
- **Keep each request within 500 characters,** including tags.
- **Write Bengali in Bengali script,** including names, and write dates as "3 November".
- **Use emotion lightly.** A happy tone suits good news. Health updates should stay calm.
- **Test the voice first.** No companion voice is listed for Bengali. Try the Hindi and English companion voices with Bengali text and choose by ear.
- **Have a fallback.** Access ends on 30 December, and judges may open the app after that. On any error, play the saved clip or switch to a public Bulbul model without tags.

**Confidentiality:** Sarvam asks early-access users not to share the model's name or the preview docs link. In public, call it "Sarvam's latest TTS model". Keep the model ID and voice ID in private environment variables, and out of the code, README, commit messages, screenshots, logs and demo video.

## Data and privacy

- **Stored data:** people (name, relationship), events (type, date, person), follow-ups (question, status), and the source transcript.
- Get the parent's agreement before processing their voice, and everyone's agreement before uploading a call recording.
- Keep API keys and real family recordings out of the public repo. Use made-up samples in the demo.
- Deleting a memory also deletes its audio, transcript and briefing clip.

## Build plan

| Day | Result |
|---|---|
| 25 Dec | Public repo; audio to transcript works; early-access voice model tested |
| 26 Dec | Events, people and follow-ups extracted and saved |
| 27 Dec | Voice briefing and "Call Maa" button work from start to finish |
| 28 Dec | "Who is this?", people map, deployment |
| 29 Dec | README, demo video, submission before midnight |

Commit every day. The leaderboard gives 5 points per commit day and a 15-point bonus for all five.

## Leaderboard scoring

Sarvam's published points (there is no maximum; every point adds up):

| What | Points | How |
|---|---|---|
| Progress | 10 / 30 / 50 | Started: public repo exists and the code calls at least one Sarvam API. Building: the core feature works on the live link or a demo clip. Shipped: final submission in, with a README with setup steps plus a working link or demo video. We keep the points for our latest stage. |
| Build with Sarvam | 10 per product, then 5 | 10 for each of the first 3 Sarvam products a feature in the code really uses, then 5 for each one after that. |
| Build streak | 5 per day | For each day we commit to the repo. Commit on all 5 days for a 15-point bonus. |
| Project score | 0–10 × 5 | Judges score five questions (below), 50 points at most. |
| Indian languages | 2 per language | For each Indian language that works in the app, up to 10 languages (20 points at most). |
| Live link | 10 once | For a link anyone can open and use. |
| Demo video | 10 once | For a video of the project working. A README with clear setup steps adds 5 more. |
| Share | 4 per post | For each social post about the build, up to 5 posts a day (20 per day at most; the count resets at 12 AM IST). |
| Product feedback | 10 once | For filling in Sarvam's product feedback form with our registered email. |

The leaderboard counts for 10% of the final score; the other 90% comes from a full review of every submission by the judges, who also pick the track winners. When points are equal, whoever sent their first update or post earlier ranks higher. Updates are reviewed in about 3 hours, with no reviews from 12 AM to 8 AM IST.

### Project score questions (0–10 each)

| Question | What the judges look for |
|---|---|
| Does it work? | Someone can use the main feature from start to finish. |
| Sarvam depth | Sarvam is at the heart of the project, not one small call. |
| Usefulness | It solves a real problem for a New Year resolution or our track (Call Family More). |
| Originality | It is a fresh idea, or a new take on a known one. |
| Polish | It is easy to use, with a clear README and demo. |

## Success measures

- The full flow runs live from audio to spoken briefing without manual fixes.
- On 10 sample clips, at least 8 give the correct event, date and person.
- No briefing contains a fact missing from its source audio.
- At least 3 of 5 interviewees describe a real case of missing or wrong information after a parent's doctor visit.

## Risks

| Risk | Response |
|---|---|
| Mixed Bengali-English audio is transcribed badly | Test real speech on day 1; let users correct the text |
| A wrong date or medicine is saved | Show the source words and ask the user to confirm |
| Users forget to record a recap | Keep it to one tap and 20 seconds |
| Credits run out (1,000 available) | Use short clips and save every result |
| An API fails during the demo | Keep saved clips and a backup video |
| Early access ends before judging finishes | Save the demo clips and test the public Bulbul fallback by 28 December |

## Open questions

1. Can a Call Family More entry use the early-access voice model, or is it only for Beta Testers entries? Ask Sarvam on Discord.
2. Is the briefing in Bengali, English or a mix? This draft assumes the user chooses, with Bengali as the default.
3. What did the five interviews show?
