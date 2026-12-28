import assert from "node:assert/strict";
import { test } from "node:test";
import { spokenDates } from "../lib/dates.ts";
import { dictate, vocabularyFor } from "../lib/dictate.ts";
import { validateExtraction } from "../lib/memory.ts";
import { readSlipFields } from "../lib/slip.ts";

const slipRecap = (...input: Parameters<typeof readSlipFields>) => readSlipFields(...input)?.text ?? null;

const input = { apiKey: "k", file: new Blob(["x"]), language: "bn-IN", names: ["Riya"] };

test("family names are sent once each, in the shape Dictate accepts", () => {
  assert.equal(vocabularyFor(["Riya", " riya ", "", "দেবু কাকু"]), '[{"word":"Riya"},{"word":"দেবু কাকু"}]');
});

test("Dictate returns the finished text and steps aside when it fails", async () => {
  let sent: FormData | undefined;
  const ok = (async (_url: string, init: RequestInit) => {
    sent = init.body as FormData;
    return Response.json({ text: " Wednesday " });
  }) as unknown as typeof fetch;
  assert.equal(await dictate({ ...input, fetchImpl: ok }), "Wednesday");
  assert.equal(sent?.get("mode"), "codemix");
  assert.equal(await dictate({ ...input, fetchImpl: async () => Response.json({}, { status: 503 }) }), null);
  assert.equal(await dictate({ ...input, fetchImpl: async () => { throw new Error("down"); } }), null);
});

test("a slip becomes one recap with a date the app can read back", () => {
  const result = { what: "USG", date: "2027-01-05", time: "10:30 AM", place: "Demo Clinic", doctor: null, bring: "Come fasting." };
  const text = slipRecap({ result }, "en-IN")!;
  assert.equal(text, "Maa's paper says: USG, Tuesday, 5 January 2027, 10:30 AM, Demo Clinic. To remember: Come fasting.");
  for (const language of ["bn-IN", "hi-IN", "en-IN"] as const) {
    assert.deepEqual(spokenDates(slipRecap({ result }, language)!, "2026-12-28", "future"), ["2027-01-05"]);
  }
});

test("a slip fills in one event and one question that survive the checks on saving", () => {
  const result = { what: "USG", date: "2027-01-05", time: "10:30 AM", place: "Demo Clinic", bring: "Come fasting. Bring old reports." };
  for (const language of ["bn-IN", "hi-IN", "en-IN"] as const) {
    const { text, draft } = readSlipFields({ result }, language)!;
    const checked = validateExtraction(draft, text);
    assert.equal(checked.dropped, 0);
    assert.deepEqual(checked.events.map((event) => [event.type, event.date]), [["USG", "2027-01-05"]]);
    assert.equal(checked.followUps.length, 1);
  }
});

test("impossible or unsure dates are left out, and an empty paper gives nothing", () => {
  assert.equal(slipRecap({ result: { what: "USG", date: "2027-02-31" } }, "en-IN"), "Maa's paper says: USG.");
  const unsure = { result: { what: "USG", date: "2027-01-05" }, annotations: { date: { confidence: 0.3 } } };
  assert.equal(slipRecap(unsure, "en-IN"), "Maa's paper says: USG.");
  assert.equal(slipRecap({ result: { what: null, date: "2027-01-05" } }, "en-IN"), null);
  assert.equal(slipRecap(null, "en-IN"), null);
});
