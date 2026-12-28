import { dictate } from "@/lib/dictate";
import { isLanguageCode } from "@/lib/languages";
import { readMemoryStore } from "@/lib/server-store";

export const maxDuration = 60;

const SARVAM_URL = "https://api.sarvam.ai/speech-to-text";
const MAX_BYTES = 1_000_000; // just over 30 seconds of 16 kHz mono WAV

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    return fail("The Sarvam API key is missing. Add SARVAM_API_KEY to .env.local and restart the app.", 500);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const language = form?.get("language");

  if (!(file instanceof File) || file.size === 0) return fail("No audio was received. Record or choose a file again.", 400);
  if (file.size > MAX_BYTES) return fail("That piece of audio is too long to send at once.", 413);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  // Recaps are tidied by Dictate. Questions to the voice assistant are short and
  // need the fastest answer, so they go straight to Saaras.
  if (form?.get("purpose") === "recap") {
    const names = await readMemoryStore((store) => store.listPeople().map((person) => person.name)).catch(() => []);
    const text = await dictate({ apiKey, file, language, names });
    if (text) return Response.json({ transcript: text });
  }

  const body = new FormData();
  body.append("file", file, "audio.wav");
  body.append("model", "saaras:v4");
  // codemix keeps English words in English inside Bengali or Hindi speech.
  body.append("mode", language === "en-IN" ? "transcribe" : "codemix");
  body.append("language_code", language);

  let response: Response;
  try {
    response = await fetch(SARVAM_URL, {
      method: "POST",
      headers: { "api-subscription-key": apiKey },
      body,
      signal: AbortSignal.timeout(40_000),
    });
  } catch {
    return fail("Sarvam didn't answer in time. Try again.", 504);
  }

  const result = await response.json().catch(() => null);

  if (!response.ok) {
    // Log the code and request id only, never the audio or the transcript.
    console.error("Sarvam speech-to-text failed", response.status, result?.error?.code, result?.error?.request_id);
    if (response.status === 403) return fail("Sarvam rejected the API key. Check SARVAM_API_KEY in .env.local.", 502);
    if (response.status === 402) return fail("Your Sarvam credits have run out.", 502);
    if (response.status === 429 || response.status === 503) return fail("Sarvam is busy. Wait a few seconds and try again.", 503);
    return fail("Sarvam couldn't read that audio. Try recording it again.", 502);
  }

  return Response.json({ transcript: result?.transcript ?? "" });
}
