import assert from "node:assert/strict";
import { test } from "node:test";
import { BriefingVoiceError, synthesizeBriefing } from "../lib/speech.ts";

const bengali = "<happy>সুসংবাদ! মা ভালো আছেন।";
const audioBytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);

function audioResponse(body: Record<string, unknown> = {}, status = 200): Response {
  return new Response(
    JSON.stringify({
      request_id: "req_test",
      audios: [Buffer.from(audioBytes).toString("base64")],
      ...body,
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

function fakeFetch(responses: Array<Response | Error>) {
  const calls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
  let index = 0;
  const impl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const entry = responses[Math.min(index++, responses.length - 1)];
    calls.push({ url: String(url), init: init ?? {}, body: JSON.parse(String(init?.body ?? "{}")) });
    if (entry instanceof Error) throw entry;
    return entry;
  }) as typeof fetch;
  return { impl, calls };
}

const fullEnv = {
  SARVAM_API_KEY: "test-key",
  SARVAM_TTS_MODEL: "private-model",
  SARVAM_TTS_VOICE_BN: "private-voice-bn",
  SARVAM_TTS_VOICE_HI: "private-voice-hi",
  SARVAM_TTS_VOICE_EN: "private-voice-en",
};

test("synthesizeBriefing uses the configured early-access model and voice", async () => {
  const { impl, calls } = fakeFetch([audioResponse()]);
  const logs: string[] = [];
  const result = await synthesizeBriefing({
    text: bengali,
    language: "bn-IN",
    env: fullEnv,
    fetchImpl: impl,
    log: (message) => logs.push(message),
  });

  assert.equal(result.usedFallback, false);
  assert.equal(result.mimeType, "audio/mpeg");
  assert.deepEqual(result.audio, audioBytes);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.sarvam.ai/text-to-speech");
  assert.equal((calls[0].init.headers as Record<string, string>)["api-subscription-key"], "test-key");
  assert.deepEqual(calls[0].body, {
    text: bengali,
    language_code: "bn-IN",
    model: "private-model",
    speaker: "private-voice-bn",
    speech_sample_rate: 16000,
    output_audio_codec: "mp3",
  });
  assert.ok(logs.some((line) => line.includes("req_test")));
  assert.ok(logs.every((line) => !line.includes("private-model") && !line.includes("private-voice-bn") && !line.includes(bengali)));
});

test("primary failure falls back to public Bulbul with tags stripped", async () => {
  const { impl, calls } = fakeFetch([
    new Response(JSON.stringify({ request_id: "req_fail", error: { code: "feature_not_enabled" } }), { status: 422 }),
    audioResponse({ request_id: "req_fallback" }),
  ]);
  const logs: string[] = [];
  const result = await synthesizeBriefing({
    text: bengali,
    language: "hi-IN",
    env: fullEnv,
    fetchImpl: impl,
    log: (message) => logs.push(message),
  });

  assert.equal(result.usedFallback, true);
  assert.deepEqual(result.audio, audioBytes);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.model, "bulbul:v3");
  assert.equal(calls[1].body.speaker, "ishita");
  assert.equal(calls[1].body.language_code, "hi-IN");
  assert.equal(calls[1].body.text, "সুসংবাদ! মা ভালো আছেন।");
  assert.ok(logs.some((line) => line.includes("422") && line.includes("req_fail")));
  assert.ok(logs.every((line) => !line.includes("private-model") && !line.includes("private-voice-hi")));
});

test("missing early-access config goes straight to the fallback", async () => {
  const { impl, calls } = fakeFetch([audioResponse()]);
  const result = await synthesizeBriefing({
    text: "सुसंस्कृत समाचार। माँ ठीक हैं।",
    language: "hi-IN",
    env: { SARVAM_API_KEY: "test-key" },
    fetchImpl: impl,
    log: () => {},
  });
  assert.equal(result.usedFallback, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, "bulbul:v3");
  assert.equal(calls[0].body.language_code, "hi-IN");
});

test("a network error on primary also falls back", async () => {
  const { impl, calls } = fakeFetch([new Error("network down"), audioResponse()]);
  const result = await synthesizeBriefing({
    text: bengali,
    language: "bn-IN",
    env: fullEnv,
    fetchImpl: impl,
    log: () => {},
  });
  assert.equal(result.usedFallback, true);
  assert.equal(calls.length, 2);
});

test("returns a friendly error when both primary and fallback fail", async () => {
  const { impl, calls } = fakeFetch([
    new Response(JSON.stringify({ error: { code: "busy" } }), { status: 503 }),
    new Response(JSON.stringify({ error: { code: "busy" } }), { status: 503 }),
  ]);
  await assert.rejects(
    synthesizeBriefing({
      text: bengali,
      language: "bn-IN",
      env: fullEnv,
      fetchImpl: impl,
      log: () => {},
    }),
    (error: unknown) => error instanceof BriefingVoiceError && /couldn't be prepared/.test(error.message),
  );
  assert.equal(calls.length, 2);
});

test("missing API key gives a clear error", async () => {
  await assert.rejects(
    synthesizeBriefing({
      text: bengali,
      language: "bn-IN",
      env: { SARVAM_TTS_MODEL: "private-model", SARVAM_TTS_VOICE_BN: "private-voice-bn" },
      fetchImpl: fakeFetch([]).impl,
      log: () => {},
    }),
    (error: unknown) => error instanceof BriefingVoiceError && /API key is missing/.test(error.message),
  );
});

test("warnings and request ids are logged without model or voice details", async () => {
  const { impl } = fakeFetch([audioResponse({ request_id: "req_warn", warnings: ["Unsupported tag ignored"] })]);
  const logs: string[] = [];
  const result = await synthesizeBriefing({
    text: bengali,
    language: "bn-IN",
    env: fullEnv,
    fetchImpl: impl,
    log: (message) => logs.push(message),
  });
  assert.equal(result.usedFallback, false);
  assert.ok(logs.some((line) => line.includes("req_warn") && line.includes("Unsupported tag ignored")));
  assert.ok(logs.every((line) => !line.includes("private-model") && !line.includes("private-voice-bn")));
});
