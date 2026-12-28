import { isLanguageCode } from "@/lib/languages";
import { SLIP_SCHEMA, readSlipFields } from "@/lib/slip";

export const maxDuration = 90;

const JOBS = "https://api.sarvam.ai/doc-ai/v1/job";
const MAX_BYTES = 4_000_000; // Vercel accepts requests up to 4.5 MB
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const GIVE_UP_MS = 60_000;
const BUSY = ["429", "500", "502", "503", "504"];

const fail = (error: string, status: number) => Response.json({ error }, { status });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Turns a photo of Maa's appointment slip into a recap, using Sarvam Document AI. */
export async function POST(request: Request) {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    return fail("The Sarvam API key is missing. Add SARVAM_API_KEY to .env.local and restart the app.", 500);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const language = form?.get("language");
  if (!(file instanceof File) || file.size === 0) return fail("No photo was received. Choose it again.", 400);
  if (file.size > MAX_BYTES) return fail("That file is too big. Choose one under 4 MB.", 413);
  if (!TYPES[file.type]) return fail("Choose a JPG, PNG or PDF.", 400);
  if (!isLanguageCode(language)) return fail("Choose Bengali, Hindi or English.", 400);

  const headers = { "api-subscription-key": apiKey };
  const giveUpAt = Date.now() + GIVE_UP_MS;
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${JOBS}/${path}`, { ...init, headers, signal: AbortSignal.timeout(path === "extract" ? 20_000 : 8_000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      // Log the code and request id only, never what the paper says.
      console.error("Sarvam Document AI failed", response.status, data?.error?.code, data?.error?.request_id);
      throw new Error(String(response.status));
    }
    return data;
  };

  try {
    const body = new FormData();
    // A plain name: the original one may say whose paper it is.
    body.append("file", file, `paper.${TYPES[file.type]}`);
    body.append("schema", JSON.stringify(SLIP_SCHEMA));
    body.append("language", language);
    const id = encodeURIComponent(String((await call("extract", { method: "POST", body })).job_id));

    let status = "pending";
    while (!["completed", "partially_completed", "failed", "rejected"].includes(status)) {
      if (Date.now() > giveUpAt) return fail("Sarvam is taking too long to read this. Try again.", 504);
      await sleep(1_500);
      try {
        status = (await call(`${id}/status`)).status;
      } catch (error) {
        // The paper is still being read, so one missed check is no reason to stop.
        const code = error instanceof Error ? error.message : "";
        if (/^\d+$/.test(code) && !BUSY.includes(code)) throw error;
      }
    }
    if (status === "failed" || status === "rejected") {
      return fail("This paper couldn't be read. Try a clearer photo, taken from straight above.", 422);
    }

    const slip = readSlipFields(await call(`${id}/results`), language);
    if (!slip) return fail("No appointment or occasion was found on this paper. You can say it in your own words instead.", 422);
    return Response.json(slip);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "402") return fail("Your Sarvam credits have run out.", 502);
    if (code === "429" || code === "503") return fail("Sarvam is busy. Wait a few seconds and try again.", 503);
    return fail("Sarvam couldn't read this paper. Try again.", 502);
  }
}
