import { stripBriefingTags } from "./briefing.ts";
import type { LanguageCode } from "./languages";

const TTS_URL = "https://api.sarvam.ai/text-to-speech";
const PRIMARY_TIMEOUT_MS = 90_000;
const FALLBACK_TIMEOUT_MS = 30_000;
const FALLBACK_MODEL = "bulbul:v3";
const FALLBACK_SPEAKER = "ishita";

const PRIMARY_VOICE_ENV: Record<LanguageCode, string> = {
  "bn-IN": "SARVAM_TTS_VOICE_BN",
  "hi-IN": "SARVAM_TTS_VOICE_HI",
  "en-IN": "SARVAM_TTS_VOICE_EN",
};

export type SpeechResult = {
  audio: Uint8Array;
  mimeType: string;
  usedFallback: boolean;
};

export type SpeechOptions = {
  text: string;
  language: LanguageCode;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  /** How long to wait for the main voice before using the fallback. */
  primaryTimeoutMs?: number;
};

/** The voice could not be prepared at all (primary and public fallback failed). */
export class BriefingVoiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BriefingVoiceError";
  }
}

type TtsReply = {
  request_id?: string;
  audios?: unknown;
  warnings?: unknown;
  error?: { code?: string; request_id?: string };
};

async function speak(input: {
  apiKey: string;
  text: string;
  language: LanguageCode;
  model: string;
  speaker: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
  log: (message: string) => void;
}): Promise<Uint8Array> {
  const response = await input.fetchImpl(TTS_URL, {
    method: "POST",
    headers: {
      "api-subscription-key": input.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: input.text,
      language_code: input.language,
      model: input.model,
      speaker: input.speaker,
      speech_sample_rate: 16_000,
      output_audio_codec: "mp3",
    }),
    signal: AbortSignal.timeout(input.timeoutMs),
  });

  const data = (await response.json().catch(() => null)) as TtsReply | null;
  const requestId = data?.request_id ?? data?.error?.request_id;
  const warnings = Array.isArray(data?.warnings) ? data.warnings : [];

  if (!response.ok) {
    input.log(
      `Sarvam TTS failed (${response.status}${data?.error?.code ? ` ${data.error.code}` : ""}${
        requestId ? `, request ${requestId}` : ""
      })`,
    );
    throw new Error("Sarvam TTS request failed.");
  }

  if (warnings.length > 0) {
    input.log(`Sarvam TTS warnings${requestId ? ` (request ${requestId})` : ""}: ${JSON.stringify(warnings)}`);
  } else if (requestId) {
    input.log(`Sarvam TTS request ${requestId}`);
  }

  const base64 = Array.isArray(data?.audios) && typeof data.audios[0] === "string" ? data.audios[0] : "";
  if (!base64) throw new Error("Sarvam TTS returned no audio.");
  const audio = new Uint8Array(Buffer.from(base64, "base64"));
  if (audio.byteLength === 0) throw new Error("Sarvam TTS returned empty audio.");
  return audio;
}

/**
 * Speaks the briefing with the early-access model configured in private env,
 * falling back to public Bulbul without tags on any failure.
 */
export async function synthesizeBriefing(options: SpeechOptions): Promise<SpeechResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? ((message: string) => console.warn(message));
  const apiKey = env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    throw new BriefingVoiceError("The Sarvam API key is missing. Add SARVAM_API_KEY to .env.local and restart the app.");
  }

  const primaryModel = env.SARVAM_TTS_MODEL?.trim();
  const primaryVoice = env[PRIMARY_VOICE_ENV[options.language]]?.trim();
  if (primaryModel && primaryVoice) {
    try {
      const audio = await speak({
        apiKey,
        text: options.text,
        language: options.language,
        model: primaryModel,
        speaker: primaryVoice,
        timeoutMs: options.primaryTimeoutMs ?? PRIMARY_TIMEOUT_MS,
        fetchImpl,
        log,
      });
      return { audio, mimeType: "audio/mpeg", usedFallback: false };
    } catch {
      log("Sarvam TTS attempt failed; using the public Bulbul fallback.");
    }
  }

  const fallbackText = stripBriefingTags(options.text);
  if (!fallbackText) {
    throw new BriefingVoiceError("The voice couldn't be prepared right now. Try again.");
  }

  try {
    const audio = await speak({
      apiKey,
      text: fallbackText,
      language: options.language,
      model: FALLBACK_MODEL,
      speaker: FALLBACK_SPEAKER,
      timeoutMs: FALLBACK_TIMEOUT_MS,
      fetchImpl,
      log,
    });
    return { audio, mimeType: "audio/mpeg", usedFallback: true };
  } catch {
    throw new BriefingVoiceError("The voice couldn't be prepared right now. Try again.");
  }
}
