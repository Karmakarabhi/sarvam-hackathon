const DECISIONS_URL = "https://api.sarvam.ai/v2/systemone";
const LIKELY = 0.7;
const MAX_QUESTIONS = 12;

type OpenQuestion = { id: string; question: string };

/**
 * Finds which open questions a new recap has answered, so Call Maa stops
 * suggesting them. Sarvam Prism gives each one a probability. Any failure
 * means "none": a question asked twice is better than a recap that won't save.
 */
export async function findAnswered(input: {
  transcript: string;
  open: OpenQuestion[];
  apiKey: string | undefined;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const open = input.open.slice(0, MAX_QUESTIONS);
  if (open.length === 0 || !input.apiKey) return [];
  try {
    const response = await (input.fetchImpl ?? fetch)(DECISIONS_URL, {
      method: "POST",
      headers: { "api-subscription-key": input.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "sarvam-prism",
        state: `Someone just spoke to their mother and said: "${input.transcript}"`,
        questions: Object.fromEntries(
          open.map(({ question }, index) => [
            `q${index}`,
            {
              type: "noul",
              instructions: `Does what they said give the actual answer to this question: "${question}"? Say no if it is not mentioned, or if the outcome is still awaited.`,
            },
          ]),
        ),
      }),
      signal: AbortSignal.timeout(4_000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      console.error("Sarvam decision failed", response.status, result?.error?.code, result?.error?.request_id);
      return [];
    }
    return open.filter((_, index) => Number(result?.answers?.[`q${index}`]?.noul) >= LIKELY).map(({ id }) => id);
  } catch (error) {
    console.error("Sarvam decision failed", error instanceof Error ? error.name : "unknown");
    return [];
  }
}
