import { addDays } from "./dates.ts";
import type { LanguageCode } from "./languages";
import { todayInIndia, type SavedMemory } from "./memory.ts";

/**
 * Three things that are too important to leave to a language model: signs of an
 * emergency, a death in the family, and plans that were cancelled or moved.
 */

type Recap = Pick<SavedMemory, "transcript" | "createdAt"> & { followUps?: { status: string }[] };
type Event = SavedMemory["events"][number];

const plain = (text: string) =>
  text.normalize("NFC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").toLowerCase();
// Letters like "ড়" and "ज़" have two spellings, so patterns are normalised the same way.
const words = (...sources: string[]) => new RegExp(sources.join("|").normalize("NFC"), "u");

const DANGER = words(
  "chest pains?|pain in (?:her |his |the )?chest|chest (?:is |has been |feels )?(?:hurting|hurts|tight|heavy)|heart attack|\\bstroke\\b",
  "(?:can'?t|cannot|can not|unable to|struggling to|hard to|not able to) breathe|(?:trouble|difficulty|problem) (?:in )?breathing|short(?:ness)? of breath|breathless",
  "unconscious|\\bfainted\\b|\\bcollapsed\\b|passed out|not responding|(?:won't|not) wak(?:e|ing) up|seizure|slurred speech|face (?:is |has )?droop",
  "(?:vomiting|coughing|coughed|vomited)(?: up)? blood|bleeding (?:heavily|a lot|badly)|heavy bleeding|bleeding (?:won't|isn't|is not|does not|doesn't) stop|suicid|overdose",
  "বুকে[^.।,]{0,14}(?:ব্যথা|ব্যাথা|চাপ|যন্ত্রণা|pain)|বুক ব্যথা|হার্ট ?অ্যাটাক|স্ট্রোক|(?:শ্বাস|নিঃশ্বাস|নিশ্বাস) নিতে[^.।,]{0,10}(?:কষ্ট|অসুবিধা|পারছে)|শ্বাসকষ্ট",
  "অজ্ঞান|জ্ঞান হারি|সাড়া দিচ্ছে না|খিঁচুনি|রক্ত ?বমি|রক্ত (?:বন্ধ হচ্ছে না|থামছে না)|আত্মহত্যা",
  "(?:सीने|छाती) में[^.।,]{0,14}(?:दर्द|जकड़न|pain)|हार्ट ?अटैक|दिल का दौरा|स्ट्रोक|लकवा|(?:साँस|सांस) (?:लेने में[^.।,]{0,10}(?:तकलीफ|तकलीफ़|दिक्कत|दिक्क़त|परेशानी)|नहीं ले पा|फूल)",
  "बेहोश|होश नहीं|दौरा पड़|(?:खून|ख़ून) की उल्टी|(?:खून|ख़ून) (?:बंद नहीं|नहीं रुक)|आत्महत्या",
);
const DENIED = words(
  "\\b(?:no|not|never|without|didn't|doesn't|isn't|wasn't|hasn't|nothing)\\b|নেই|হয়নি|হয় নি|হচ্ছে না|ছিল না|नहीं|नही",
);
const LONG_AGO = words("last year|years? ago|months? ago|গত বছর|বছর আগে|মাস আগে|पिछले साल|साल पहले|महीने पहले|when (?:i|she|he) was (?:young|small)");

/** True if the words describe something that may need an ambulance now. */
export function soundsUrgent(text: string): boolean {
  return plain(text)
    .split(/[.!?।;,\n]| but | কিন্তু | लेकिन | मगर /u)
    .some((part) => {
      const sign = part.match(DANGER);
      if (!sign || LONG_AGO.test(part)) return false;
      // The sign is taken out first, because "not responding" is not a denial.
      return !DENIED.test(part.replace(sign[0], " "));
    });
}

/** Fixed words, checked by a person. 112 works across India; 108 is the ambulance number in most states. */
export const URGENT_HELP: Record<LanguageCode, string> = {
  "bn-IN":
    "এটা জরুরি হতে পারে। এখনই বাড়িতে ফোন করো। এখনও এমন হলে 112 বা 108-এ ফোন করে অ্যাম্বুলেন্স ডাকো, অথবা কাছের কাউকে বলো এখনই হাসপাতালে নিয়ে যেতে।",
  "hi-IN":
    "यह इमरजेंसी हो सकती है। अभी घर फ़ोन कीजिए। अगर तकलीफ़ अब भी है, तो 112 या 108 पर फ़ोन करके एम्बुलेंस बुलाइए, या पास के किसी व्यक्ति से तुरंत अस्पताल ले जाने को कहिए।",
  "en-IN":
    "This may be an emergency. Call home now. If it is still happening, call 112 or 108 for an ambulance, or ask someone nearby to take them to a hospital straight away.",
};

/** An urgent recap from today or yesterday whose questions are still open. */
export function urgentRecap<T extends Recap>(memories: T[], today: string): T | null {
  return (
    memories.find(
      (memory) =>
        todayInIndia(new Date(memory.createdAt)) >= addDays(today, -1) &&
        soundsUrgent(memory.transcript) &&
        (!memory.followUps?.length || memory.followUps.some((followUp) => followUp.status === "open")),
    ) ?? null
  );
}

const DEATH = words(
  "passed away|\\bdied\\b|\\bis no more\\b|\\bfuneral\\b|\\bcremat",
  "মারা (?:গেছ|গিয়েছ|গেল|যান)|মৃত্যু|আর নেই|শ্রাদ্ধ",
  "निधन|देहांत|गुज़र ग|गुजर ग|मृत्यु|नहीं रह[ेी]|चल बस|श्राद्ध",
);
const MOURNING_DAYS = 30;

export function recentDeath(memories: Recap[], today: string): boolean {
  return memories.some(
    (memory) =>
      todayInIndia(new Date(memory.createdAt)) >= addDays(today, -MOURNING_DAYS) && DEATH.test(plain(memory.transcript)),
  );
}

// "Maa passed away", but not "Maa's friend passed away" or "Maa's mother passed away".
const MAA_DIED = words(
  "(?:^|[.!?,;] ?|\\bmy |\\bthat |\\band )(?:maa|ma|mom|mum|mummy|mother|amma)(?: has| just| is| was)*(?: sadly| suddenly| peacefully)? (?:passed away|died|no more)",
  "(?:^|[.!?।,] ?|আমার |আমাদের )মা (?:[^.!?।,\\s]+ ){0,3}(?:মারা (?:গেছ|গিয়েছ|গেল|যান)|আর নেই)",
  "(?:^|[.!?।,] ?|मेरी |हमारी )(?:माँ|मां) (?:[^.!?।,\\s]+ ){0,3}(?:गुज़र ग|गुजर ग|चल बस|नहीं रह[ेी])|(?:^|[.!?।,] ?|मेरी |हमारी )(?:माँ|मां) का (?:[^.!?।,\\s]+ ){0,2}(?:निधन|देहांत)",
);

/** Maa herself has died, so nothing may suggest calling or asking her, ever again. */
export function maaDied(memories: Pick<SavedMemory, "transcript">[]): boolean {
  return memories.some((memory) => MAA_DIED.test(plain(memory.transcript)));
}

const ASKS_WHAT_TO_SAY = words(
  "\\b(?:ask|talk|say|tell|call)\\b|জিজ্ঞ|জিগ্|কথা|বলব|বলি|বলা|ফোন|पूछ|बात|बोल|कह|फ़ोन|फोन",
);

/** Fixed words for "What should I ask Maa?" after she has died. The model finds cold ways to say it. */
const CONDOLENCE: Record<LanguageCode, string> = {
  "bn-IN": "মায়ের জন্য আমি খুব দুঃখিত। কাছের কাউকে বলো তোমার কেমন লাগছে, অথবা বাড়ির সবার সঙ্গে মায়ের কোনো স্মৃতি ভাগ করে নাও।",
  "hi-IN": "माँ के जाने का मुझे बहुत दुख है। किसी अपने को बताइए कि आपको कैसा लग रहा है, या घरवालों के साथ माँ की कोई याद बाँटिए।",
  "en-IN": "I am so sorry about Maa. Tell someone close to you how you are feeling, or share a memory of her with your family.",
};

export function condolence(memories: Pick<SavedMemory, "transcript">[], question: string, language: LanguageCode): string {
  return maaDied(memories) && ASKS_WHAT_TO_SAY.test(plain(question)) ? CONDOLENCE[language] : "";
}

const CANCELLED = words("cancel|called off|বাতিল|ক্যানসেল|ক্যান্সেল|रद्द|कैंसिल|कैंसल");
const MOVED = words(
  "\\bmoved\\b|shifted|postponed|rescheduled|preponed|pushed (?:back|to)|changed to|new date|পিছিয়ে|পিছিয়েছে|এগিয়ে (?:এনে|আনা)|বদলে|টা বদল|তারিখ বদল|टल ग|आगे बढ़|बदल",
);
const CANCELLED_LABEL = " (cancelled)";

export function isCancelled(quote: string): boolean {
  return CANCELLED.test(plain(quote));
}

export const cancelledType = (type: string) => (type.endsWith(CANCELLED_LABEL) ? type : type + CANCELLED_LABEL);
const baseType = (type: string) => type.toLowerCase().replace(CANCELLED_LABEL, "").trim();

/**
 * Splits events into plans that still stand and those a newer recap cancelled
 * or moved, so nobody is reminded about a test that isn't happening.
 */
export function splitPlans(memories: Pick<SavedMemory, "transcript" | "events" | "createdAt">[]): {
  standing: Event[];
  dropped: Event[];
} {
  const standing: Event[] = [];
  const dropped: Event[] = [];
  const replaced = new Set<string>();
  const newestFirst = [...memories].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const memory of newestFirst) {
    for (const event of memory.events) {
      const gone = isCancelled(event.quote) || replaced.has(baseType(event.type));
      (gone ? dropped : standing).push(event);
    }
    if (CANCELLED.test(plain(memory.transcript)) || MOVED.test(plain(memory.transcript))) {
      for (const event of memory.events) {
        if (isCancelled(event.quote) || MOVED.test(plain(event.quote))) replaced.add(baseType(event.type));
      }
    }
  }
  return { standing, dropped };
}
