import type { LanguageCode } from "./languages";
import { encodeWav, splitAtPauses } from "./split";

const SAMPLE_RATE = 16_000;
export const MAX_SECONDS = 180;

async function toMonoSamples(audio: Blob): Promise<Float32Array> {
  // Decoding through a 16 kHz context also resamples to 16 kHz.
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  let decoded: AudioBuffer;
  try {
    decoded = await context.decodeAudioData(await audio.arrayBuffer());
  } catch {
    throw new Error("This browser can't open that audio file. Try an MP3, M4A or WAV file.");
  }

  if (decoded.duration > MAX_SECONDS) {
    throw new Error("That audio is longer than 3 minutes. Choose a shorter clip.");
  }

  const mono = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const data = decoded.getChannelData(channel);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
  }
  return mono;
}

export async function transcribe(
  audio: Blob,
  language: LanguageCode,
  onProgress: (done: number, total: number) => void,
  purpose: "recap" | "question" = "recap",
): Promise<string> {
  const chunks = splitAtPauses(await toMonoSamples(audio), SAMPLE_RATE);
  const parts: string[] = [];
  onProgress(0, chunks.length);

  for (const chunk of chunks) {
    const form = new FormData();
    form.append("file", encodeWav(chunk, SAMPLE_RATE), "audio.wav");
    form.append("language", language);
    form.append("purpose", purpose);

    const response = await fetch("/api/transcribe", { method: "POST", body: form }).catch(() => {
      throw new Error("Couldn't reach the app. Check your internet connection and try again.");
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || typeof body?.transcript !== "string") {
      throw new Error(body?.error ?? "The audio couldn't be written down. Try again.");
    }

    parts.push(body.transcript.trim());
    onProgress(parts.length, chunks.length);
  }

  return parts.filter(Boolean).join(" ");
}
