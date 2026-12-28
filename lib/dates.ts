/**
 * Works out calendar dates from the words someone actually said. The language
 * model only tells us whether something is past or future; the arithmetic is
 * done here, because models often get weekdays and the turn of the year wrong.
 */

export type Timing = "past" | "today" | "future" | "unclear";

const DAY = 86_400_000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (time: number) => new Date(time).toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return toIso(toTime(iso) + days * DAY);
}

export function weekdayName(iso: string): string {
  return WEEKDAYS[new Date(toTime(iso)).getUTCDay()];
}

/** For example "Tuesday, 5 January 2027". The weekday makes a wrong date easy to spot. */
export function readableDate(iso: string): string {
  const date = new Date(toTime(iso));
  const month = date.toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
  return `${weekdayName(iso)}, ${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`;
}

const WEEKDAY_WORDS: string[][] = [
  ["sunday", "রবিবার", "रविवार", "इतवार"],
  ["monday", "সোমবার", "सोमवार"],
  ["tuesday", "মঙ্গলবার", "मंगलवार"],
  ["wednesday", "বুধবার", "बुधवार"],
  ["thursday", "বৃহস্পতিবার", "বিষ্যুদবার", "गुरुवार", "बृहस्पतिवार", "वीरवार"],
  ["friday", "শুক্রবার", "शुक्रवार"],
  ["saturday", "শনিবার", "शनिवार"],
];

const MONTH_WORDS: string[][] = [
  ["january", "jan", "জানুয়ারি", "জানুয়ারী", "जनवरी"],
  ["february", "feb", "ফেব্রুয়ারি", "ফেব্রুয়ারী", "फरवरी", "फ़रवरी"],
  ["march", "মার্চ", "मार्च"],
  ["april", "apr", "এপ্রিল", "अप्रैल"],
  ["may", "মে", "मई"],
  ["june", "জুন", "जून"],
  ["july", "জুলাই", "जुलाई"],
  ["august", "aug", "আগস্ট", "অগাস্ট", "अगस्त"],
  ["september", "sept", "sep", "সেপ্টেম্বর", "सितंबर", "सितम्बर"],
  ["october", "oct", "অক্টোবর", "अक्टूबर", "अक्तूबर"],
  ["november", "nov", "নভেম্বর", "नवंबर", "नवम्बर"],
  ["december", "dec", "ডিসেম্বর", "दिसंबर", "दिसम्बर"],
];

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// Bengali and Hindi add short endings to these words, as in "মঙ্গলবারে".
const ENDING = "(?:ের|এর|ে|র|কে|তে)?";
// Not a lookbehind: Safari before 16.4 fails to load a page that uses one.
const START = "(?:^|[^\\p{L}\\p{M}\\p{N}])";
const END = "(?![\\p{L}\\p{M}\\p{N}])";

/** One spelling for composed letters, digits and spaces, so patterns can match. */
function normalize(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/\s+/g, " ")
    .toLowerCase();
}

const alternatives = (lists: string[][]) =>
  lists
    .flat()
    .map((word) => word.normalize("NFC").toLowerCase())
    .sort((a, b) => b.length - a.length)
    .join("|");

function indexOfWord(lists: string[][], word: string): number {
  return lists.findIndex((list) => list.some((item) => item.normalize("NFC").toLowerCase() === word));
}

const pattern = (source: string) => new RegExp(`${START}(?:${source})${END}`, "gu");

const MONTH = alternatives(MONTH_WORDS);
const WEEKDAY = alternatives(WEEKDAY_WORDS);
const LAST = "last|past|previous|গত|गत|पिछले|पिछली|पिछला|बीते";
const NEXT = "next|coming|this coming|আগামী|সামনের|अगले|अगली|अगला|आने वाले|आगामी";

const DAY_MONTH = pattern(
  // "from 5 to 7 January" starts on the 5th.
  `(?:(?:${WEEKDAY})${ENDING},? (?:the )?)?(\\d{1,2})(?:st|nd|rd|th|ই|শে|লা|রা|ঠা)?(?: ?(?:to|and|-|–|থেকে|से) ?(?:the )?\\d{1,2}(?:st|nd|rd|th|ই|শে|লা|রা|ঠা)?)?(?: of)? (${MONTH})${ENDING}(?:,? (\\d{4}))?`,
);
const MONTH_DAY = pattern(
  `(?:(?:${WEEKDAY})${ENDING},? )?(${MONTH})${ENDING} (?:(?:মাসের|महीने की|महीने के|माह की|की|के) )?(?:the )?(\\d{1,2})(?:st|nd|rd|th|ই|শে|লা|রা|ঠা)?(?: (?:তারিখ${ENDING}|तारीख))?(?:,? (\\d{4}))?`,
);
const NEXT_MONTH = "next month|(?:আগামী|সামনের|পরের) মাসে(?:র)?|अगले महीने|अगले माह";
const LAST_MONTH = "last month|(?:গত|আগের) মাসে(?:র)?|पिछले महीने|पिछले माह";
const NEXT_WEEK = "next week|(?:আগামী|সামনের|পরের) সপ্তাহে(?:র)?|अगले (?:हफ्ते|हफ़्ते|सप्ताह)";
const LAST_WEEK = "last week|গত সপ্তাহে(?:র)?|पिछले (?:हफ्ते|हफ़्ते|सप्ताह)";
const DAY_ONLY = pattern(
  `(?:(${NEXT_MONTH}|${LAST_MONTH}),? (?:(?:की|के) )?)?(?:on the (\\d{1,2})(?:st|nd|rd|th)|(\\d{1,2}) ?(?:তারিখ${ENDING}|तारीख))(?: of (${NEXT_MONTH}|${LAST_MONTH}))?`,
);
const DAYS_AWAY = pattern(
  `(\\d{1,2}|${NUMBER_WORDS.slice(1).join("|")}) days? ago|in (\\d{1,2}|${NUMBER_WORDS.slice(1).join("|")}) days?(?:' time)?`,
);
const WEEKDAY_ONLY = pattern(
  `(?:(${NEXT_WEEK}|${LAST_WEEK}),? (?:(?:on|के) )?)?(?:(${LAST}|${NEXT}) )?(${WEEKDAY})${ENDING}(?: (?:of )?(${NEXT_WEEK}|${LAST_WEEK}))?`,
);
const isOneOf = (source: string, text: string) => new RegExp(`^(?:${source})$`, "u").test(text);

// "Was", "had gone" and so on: the speaker is clearly looking back.
const LOOKING_BACK = pattern("was|were|had|went|happened|[\\p{L}\\p{M}]*ছিল(?:েন|াম|ো)?|था|थी|थीं|थे");

// "The day before Friday", "a week from Tuesday", "শুক্রবারের আগের দিন".
const SHIFT_BEFORE: Array<[RegExp, number]> = [
  [/(?:^|[^\p{L}])day before (?:the )?$/u, -1],
  [/(?:^|[^\p{L}])day after (?:the )?$/u, 1],
  [/(?:^|[^\p{L}])(?:a|one|1) week (?:from|after) $/u, 7],
  [/(?:^|[^\p{L}])(?:two|2) weeks (?:from|after) $/u, 14],
];
const SHIFT_AFTER: Array<[RegExp, number]> = [
  [/^,? ?(?:আগের দিন|(?:से |के )?एक दिन पहले)/u, -1],
  [/^,? ?(?:পরের দিন|(?:से |के )?एक दिन बाद|के अगले दिन)/u, 1],
];

const FIXED: Array<[RegExp, number]> = [
  [pattern("(?:the )?day before yesterday"), -2],
  [pattern("(?:the )?day after tomorrow"), 2],
  [pattern("yesterday|last night|গতকাল(?:কে|ের)?|গত ?রাতে"), -1],
  [pattern("tomorrow|আগামী ?কাল(?:কে|ের)?|आने वाले कल|आगामी कल"), 1],
  [pattern("today|tonight|this (?:morning|afternoon|evening)|আজ(?:কে|কের|ও|ই)?|आज"), 0],
];

// "কাল", "कल", "পরশু" and "परसों" mean the same distance in either direction.
const EITHER_WAY: Array<[RegExp, number]> = [
  [pattern("পরশু(?:দিন)?|परसों"), 2],
  [pattern("কাল(?:কে|কের)?|कल"), 1],
];

const VAGUE = pattern(
  "soon|next (?:week|month|year)|last (?:week|month|year)|these days|recently|আগামী (?:সপ্তাহে|মাসে)|গত (?:সপ্তাহে|মাসে)|अगले (?:हफ्ते|हफ़्ते|महीने)|पिछले (?:हफ्ते|हफ़्ते|महीने)|जल्द|जल्दी|শিগগির",
);

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCMonth() === month && date.getUTCDate() === day ? toIso(date.getTime()) : null;
}

/** Picks the candidate that fits the tense, unless that is absurdly far away. */
function pick(candidates: Array<string | null>, today: string, timing: Timing, farAway: number): string | null {
  const now = toTime(today);
  const distance = (iso: string) => Math.abs(toTime(iso) - now) / DAY;
  const sorted = candidates.filter((iso): iso is string => iso !== null).sort((a, b) => distance(a) - distance(b));
  if (sorted.length === 0) return null;
  const nearest = sorted[0];
  const fitting = sorted.find((iso) =>
    timing === "past" ? iso <= today : timing === "future" ? iso >= today : timing === "today" ? iso === today : true,
  );
  if (!fitting) return nearest;
  // "5 January" said on 28 December is next week, even if the model says "past".
  return distance(fitting) > farAway && distance(nearest) < 60 ? nearest : fitting;
}

/** Every distinct day named in the text, worked out from `today`. */
export function spokenDates(text: string, today: string, timing: Timing = "unclear"): string[] {
  let rest = normalize(text);
  const lookingBack = timing === "past" && LOOKING_BACK.test(rest);
  LOOKING_BACK.lastIndex = 0;
  const found: Array<{ at: number; iso: string }> = [];

  // Matches are blanked out so "Tuesday, 29 December" counts as one day.
  const take = (regex: RegExp, resolve: (match: RegExpMatchArray) => string | null) => {
    for (const match of [...rest.matchAll(regex)]) {
      const iso = resolve(match);
      if (iso) {
        const lead = match[0].match(/^[^\p{L}\p{M}\p{N}]/u)?.[0].length ?? 0;
        const before = rest.slice(0, match.index! + lead);
        const after = rest.slice(match.index! + match[0].length);
        const shift =
          SHIFT_BEFORE.find(([words]) => words.test(before))?.[1] ?? SHIFT_AFTER.find(([words]) => words.test(after))?.[1] ?? 0;
        found.push({ at: match.index!, iso: addDays(iso, shift) });
      }
      rest = rest.slice(0, match.index) + "\u0000".repeat(match[0].length) + rest.slice(match.index! + match[0].length);
    }
  };

  const [thisYear, thisMonth] = today.split("-").map(Number);
  const dayMonth = (day: string, monthWord: string, year?: string) => {
    const month = indexOfWord(MONTH_WORDS, monthWord);
    if (year) return validDate(Number(year), month, Number(day));
    const years = [thisYear - 1, thisYear, thisYear + 1];
    return pick(years.map((value) => validDate(value, month, Number(day))), today, timing, lookingBack ? Infinity : 300);
  };

  take(DAY_MONTH, (match) => dayMonth(match[1], match[2], match[3]));
  take(MONTH_DAY, (match) => dayMonth(match[2], match[1], match[3]));
  take(DAY_ONLY, (match) => {
    const day = Number(match[2] ?? match[3]);
    const inMonth = (offset: number) => {
      const first = new Date(Date.UTC(thisYear, thisMonth - 1 + offset, 1));
      return validDate(first.getUTCFullYear(), first.getUTCMonth(), day);
    };
    const named = match[1] ?? match[4];
    if (named) return inMonth(isOneOf(NEXT_MONTH, named) ? 1 : -1);
    const months = [-1, 0, 1].map(inMonth);
    return pick(months, today, timing, 60);
  });
  take(DAYS_AWAY, (match) => {
    // "It went away in two days" is about how long it took, not a day to come.
    if (!match[1] && timing === "past") return null;
    const word = match[1] ?? match[2];
    const count = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS.indexOf(word);
    return addDays(today, match[1] ? -count : count);
  });
  for (const [regex, days] of FIXED) take(regex, () => addDays(today, days));
  for (const [regex, days] of EITHER_WAY) {
    take(regex, () => (timing === "past" ? addDays(today, -days) : timing === "future" ? addDays(today, days) : null));
  }
  take(WEEKDAY_ONLY, (match) => {
    const ahead = (indexOfWord(WEEKDAY_WORDS, match[3]) - new Date(toTime(today)).getUTCDay() + 7) % 7;
    const week = match[1] ?? match[4];
    if (week) {
      // Weeks start on Monday, so from a Monday "next week on Tuesday" is 8 days away.
      const fromMonday = (iso: string) => (new Date(toTime(iso)).getUTCDay() + 6) % 7;
      const day = addDays(today, ahead);
      const thisWeek = addDays(today, fromMonday(day) - fromMonday(today));
      return addDays(thisWeek, isOneOf(NEXT_WEEK, week) ? 7 : -7);
    }
    const next = addDays(today, ahead || 7);
    const last = addDays(today, ahead - 7);
    if (match[2]) return isOneOf(LAST, match[2]) ? last : next;
    if (timing === "today" && ahead === 0) return today;
    if (timing === "past") return last;
    // Without a clear tense, a bare weekday could be either one.
    return timing === "future" ? next : null;
  });

  return [...new Set(found.sort((a, b) => a.at - b.at).map((item) => item.iso))];
}

/**
 * The date to save for an event. Words from the transcript come first, then
 * the model's short phrase, and its own date only when neither names a day.
 */
export function resolveEventDate(input: {
  quote: string;
  dateText: string | null;
  modelDate: string | null;
  timing: Timing;
  today: string;
}): string | null {
  const { quote, dateText, modelDate, timing, today } = input;
  const inQuote = spokenDates(quote, today, timing);
  const inPhrase = dateText ? spokenDates(dateText, today, timing) : [];

  if (inPhrase.length === 1 && (inQuote.length === 0 || inQuote.includes(inPhrase[0]))) return inPhrase[0];
  if (inQuote.length === 1) return inQuote[0];
  if (inQuote.length > 1) return modelDate && inQuote.includes(modelDate) ? modelDate : null;

  // "Next week" or "soon" names no day, so any exact date would be a guess.
  if (normalize(`${dateText ?? ""} | ${quote}`).match(VAGUE)) return null;
  // Words for these days are always recognised above, so with none of them
  // said, a date this close is the model filling a gap ("the report is normal").
  if (modelDate && modelDate >= addDays(today, -1) && modelDate <= addDays(today, 1)) return null;
  if (modelDate && ((timing === "future" && modelDate < today) || (timing === "past" && modelDate > today))) return null;
  return modelDate;
}

const RELATIVE_DAY = pattern(
  "today|tonight|yesterday|tomorrow|last night|this (?:morning|afternoon|evening)|আজ(?:কে|কের|ও|ই)?|কাল(?:কে|কের)?|গতকাল(?:কে|ের)?|আগামী ?কাল(?:কে|ের)?|পরশু(?:দিন)?|आज|कल|परसों",
);

const AHEAD = pattern(
  "next|soon|upcoming|coming|later|planned|scheduled|will|going to|tomorrow|আগামী|আগামীকাল|পরের|সামনের|শিগগির|শীঘ্রই|হবে|হওয়ার কথা|अगले|अगली|आने वाले|आने वाली|जल्द|जल्दी|होगा|होगी|होंगे|होने वाला|होने वाली|होना है",
);

/** True if the words speak of something still to come, such as "next month". */
export function soundsAhead(text: string): boolean {
  return normalize(text).match(AHEAD) !== null;
}

/** True if the words are only correct on the day they were written. */
export function saysRelativeDay(text: string): boolean {
  return normalize(text).match(RELATIVE_DAY) !== null;
}
