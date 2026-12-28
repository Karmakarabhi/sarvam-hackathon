/**
 * Sarvam Dictate writes down what someone meant, not every word: "Tuesday, no
 * sorry, Wednesday" becomes "Wednesday". It also spells the family's names the
 * way they are already saved, so a recap links to the right person.
 */
const DICTATE_URL = "https://api.sarvam.ai/v2/dictate";
const MAX_NAMES = 100;

export function vocabularyFor(names: string[]): string {
  const seen = new Set<string>();
  const words = names.flatMap((name) => {
    const word = name.trim().slice(0, 80);
    // Dictate refuses the same word twice, whatever its capitals.
    const key = word.toLowerCase();
    if (!word || seen.has(key)) return [];
    seen.add(key);
    return [{ word }];
  });
  return JSON.stringify(words.slice(0, MAX_NAMES));
}

/** The finished text, or null if Dictate couldn't help and plain speech-to-text should. */
export async function dictate(input: {
  apiKey: string;
  file: Blob;
  language: string;
  names: string[];
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const body = new FormData();
  body.append("file", input.file, "audio.wav");
  body.append("language_code", input.language);
  // codemix keeps English words in English inside Bengali or Hindi speech.
  body.append("mode", input.language === "en-IN" ? "transcribe" : "codemix");
  if (input.names.length > 0) body.append("vocabulary", vocabularyFor(input.names));

  try {
    const response = await (input.fetchImpl ?? fetch)(DICTATE_URL, {
      method: "POST",
      headers: { "api-subscription-key": input.apiKey },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      console.error("Sarvam Dictate failed", response.status, result?.error?.code, result?.error?.request_id);
      return null;
    }
    const text = typeof result?.text === "string" ? result.text.trim() : "";
    return text || null;
  } catch {
    console.error("Sarvam Dictate didn't answer in time");
    return null;
  }
}
