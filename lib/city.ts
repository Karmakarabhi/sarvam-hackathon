import { addDays, readableDate } from "./dates.ts";
import { todayInIndia } from "./memory.ts";

/**
 * Finds the few things about Maa's city worth raising on a call: a notable
 * earthquake nearby, or notable weather today or tomorrow. Most days the answer
 * is nothing, so the limits below are strict on purpose.
 */

export type Place = { name: string; region: string; lat: number; lon: number };
export type CityNote = {
  kind: "earthquake" | "weather";
  /** Worth asking about straight away, before anything else. */
  serious: boolean;
  /** YYYY-MM-DD in India. */
  date: string;
  /** A plain English fact for the language model. */
  fact: string;
};
type Options = { now?: Date; fetchImpl?: typeof fetch };

const HOUR = 3_600_000;
const TIMEOUT = 3_500;
const MAX_NOTES = 3;
const MAX_PLACES = 5;
const MAX_QUERY = 60;

const clip = (value: unknown, limit: number) =>
  typeof value === "string" ? Array.from(value.replace(/\s+/g, " ").trim()).slice(0, limit).join("").trim() : "";

/** Names end up in the model's prompt, so only characters found in names stay. */
const cleanName = (value: unknown) =>
  clip(typeof value === "string" ? value.replace(/[^\p{L}\p{M}\p{N}\s.,'’()/-]/gu, " ") : "", 60);

/** "Bārāsat" becomes "Barasat", which is easier to read and to say aloud. */
const plainLetters = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");

/** Checks a place sent by the browser. Only India and its neighbours are accepted. */
export function cleanPlace(value: unknown): Place | null {
  const input = value as Partial<Place> | null | undefined;
  const name = cleanName(input?.name);
  const { lat, lon } = input ?? {};
  if (!name || typeof lat !== "number" || typeof lon !== "number") return null;
  if (!(lat >= 5 && lat <= 38 && lon >= 60 && lon <= 102)) return null;
  return { name, region: cleanName(input?.region), lat, lon };
}

/** The race is for a fetch that ignores its abort signal. */
async function getJson(url: string, revalidate: number, fetchImpl: typeof fetch): Promise<unknown> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Timed out"));
      controller.abort();
    }, TIMEOUT);
  });
  const load = async () => {
    const response = await fetchImpl(url, { signal: controller.signal, next: { revalidate } });
    if (!response.ok) throw new Error(`Status ${response.status}`);
    return (await response.json()) as unknown;
  };
  try {
    return await Promise.race([load(), late]);
  } finally {
    clearTimeout(timer);
  }
}

// The search service only knows the current English names of these cities.
const OTHER_NAMES: Record<string, string> = {
  calcutta: "Kolkata",
  কলকাতা: "Kolkata",
  कोलकाता: "Kolkata",
  শিলিগুড়ি: "Siliguri",
  शिलीगुड़ी: "Siliguri",
  হাওড়া: "Howrah",
  দুর্গাপুর: "Durgapur",
  bombay: "Mumbai",
  मुंबई: "Mumbai",
  दिल्ली: "Delhi",
  madras: "Chennai",
  bangalore: "Bengaluru",
  mysore: "Mysuru",
  poona: "Pune",
  baroda: "Vadodara",
  cochin: "Kochi",
  trivandrum: "Thiruvananthapuram",
  benares: "Varanasi",
  banaras: "Varanasi",
  allahabad: "Prayagraj",
  gurgaon: "Gurugram",
  burdwan: "Bardhaman",
};
const CURRENT_NAMES = new Map(Object.entries(OTHER_NAMES).map(([old, name]) => [old.normalize("NFC"), name]));
const NEIGHBOURS = new Set(["IN", "BD", "NP", "BT", "LK", "PK", "MM"]);

type FoundPlace = {
  name?: string;
  admin1?: string;
  latitude?: number;
  longitude?: number;
  country_code?: string;
  country?: string;
  feature_code?: string;
  population?: number;
};

/** Indian places first. Throws if the search service can't be reached. */
export async function searchPlaces(query: string, fetchImpl: typeof fetch = fetch): Promise<Place[]> {
  const typed = clip(query, MAX_QUERY).normalize("NFC");
  if (typed.length < 2) return [];
  const name = CURRENT_NAMES.get(typed.toLowerCase()) ?? typed;
  const search = async (country?: string) => {
    const params = new URLSearchParams({ name, count: "20", language: "en", format: "json" });
    if (country) params.set("countryCode", country);
    const url = `https://geocoding-api.open-meteo.com/v1/search?${params}`;
    const body = (await getJson(url, 86_400, fetchImpl)) as { results?: FoundPlace[] } | null;
    return Array.isArray(body?.results) ? body.results : [];
  };
  // Without a separate Indian search, "Salem" would be mostly American towns.
  const answers = await Promise.allSettled([search("IN"), search()]);
  if (answers.every((answer) => answer.status === "rejected")) throw new Error("City search is unavailable");

  const wanted = name.split(",")[0].trim().toLowerCase();
  // Indian hamlets with no known population don't outrank a city like Dhaka.
  const rank = (item: FoundPlace) =>
    (plainLetters(item.name ?? "").toLowerCase() === wanted ? 2 : 0) + (item.country_code === "IN" && item.population ? 1 : 0);
  const found = answers
    .flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []))
    // PPL codes are towns and cities. The rest are airports, hills and so on.
    .filter((item) => NEIGHBOURS.has(item.country_code ?? "") && item.feature_code?.startsWith("PPL"))
    .sort((a, b) => rank(b) - rank(a) || (b.population ?? 0) - (a.population ?? 0));

  const places = new Map<string, Place>();
  for (const item of found) {
    const region = [item.admin1, item.country_code === "IN" ? "" : item.country].filter(Boolean).join(", ");
    const place = cleanPlace({
      name: plainLetters(item.name ?? ""),
      region: plainLetters(region),
      lat: item.latitude,
      lon: item.longitude,
    });
    const key = `${place?.name}|${place?.region}`;
    // Villages often share a name and state. The largest one comes first.
    if (place && !places.has(key)) places.set(key, place);
  }
  return [...places.values()].slice(0, MAX_PLACES);
}

function distanceKm(from: Place, lat: number, lon: number): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const a =
    Math.sin(rad(lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(lat)) * Math.sin(rad(lon - from.lon) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(a));
}

/**
 * How far away an earthquake of each size is still worth mentioning. These are
 * roughly where weak shaking is expected in India, and half the distance is
 * roughly where most people indoors would notice it. Worked out from Szeliga
 * and others (2010), https://pubs.usgs.gov/publication/70042312
 */
const QUAKE_REACH = [
  { magnitude: 7.5, km: 1000 },
  { magnitude: 6.5, km: 600 },
  { magnitude: 5.5, km: 300 },
  { magnitude: 4.5, km: 150 },
];

type Quake = {
  properties?: { mag?: number | null; place?: string | null; time?: number };
  geometry?: { coordinates?: number[] } | null;
};

const dayWord = (date: string, today: string) =>
  date === today ? "today" : date === addDays(today, -1) ? "yesterday" : "two days ago";

/** At most one note, because one earthquake can have many aftershocks. */
async function earthquakeNotes(place: Place, now: Date, fetchImpl: typeof fetch): Promise<CityNote[]> {
  const since = now.getTime() - 48 * HOUR;
  const params = new URLSearchParams({
    format: "geojson",
    eventtype: "earthquake",
    latitude: place.lat.toFixed(1),
    longitude: place.lon.toFixed(1),
    maxradiuskm: "1000",
    minmagnitude: "4.5",
    // Whole hours, so that repeated requests can share a cached answer.
    starttime: new Date(Math.floor(since / HOUR) * HOUR).toISOString(),
    orderby: "magnitude",
    limit: "100",
  });
  const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?${params}`;
  const body = (await getJson(url, 600, fetchImpl)) as { features?: Quake[] } | null;
  const today = todayInIndia(now);

  const notable = (body?.features ?? []).flatMap(({ properties, geometry }) => {
    const { mag, place: where, time } = properties ?? {};
    const [lon, lat] = geometry?.coordinates ?? [];
    if (typeof mag !== "number" || typeof time !== "number" || typeof lat !== "number" || typeof lon !== "number") return [];
    if (time < since || time > now.getTime()) return [];
    const km = distanceKm(place, lat, lon);
    const reach = QUAKE_REACH.find((item) => mag >= item.magnitude)?.km ?? 0;
    if (km > reach) return [];
    const date = todayInIndia(new Date(time));
    const near = cleanName(where);
    const distance = km < 10 ? "less than 10 km" : `about ${Math.round(km / 10) * 10} km`;
    const fact =
      `A magnitude ${mag.toFixed(1)} earthquake was recorded ${near ? `at ${near}, ` : ""}${distance} from ${place.name}, ` +
      `${dayWord(date, today)} (${readableDate(date)})`;
    return [{ mag, note: { kind: "earthquake" as const, serious: km <= reach / 2, date, fact } }];
  });
  notable.sort((a, b) => Number(b.note.serious) - Number(a.note.serious) || b.mag - a.mag);
  return notable.slice(0, 1).map((item) => item.note);
}

/** India's weather office has separate limits for hills but gives no height. */
const HILLS_FROM_METRES = 1000;

type Forecast = {
  elevation?: number;
  daily?: Partial<
    Record<
      "weather_code" | "temperature_2m_max" | "temperature_2m_min" | "precipitation_sum" | "wind_gusts_10m_max",
      Array<number | null>
    >
  > & { time?: string[] };
  hourly?: { time?: string[]; visibility?: Array<number | null> };
};
type DayWeather = {
  hills: boolean;
  code: number;
  high: number;
  low: number;
  rain: number;
  gust: number;
  /** Lowest visibility in metres, in the hours still to come. */
  visibility: number;
};
type Finding = { text: string; serious: boolean };

/**
 * One rule for each kind of weather, most important first. A missing number is
 * NaN, which fails every comparison. The rain, heat and cold limits are from
 * the India Meteorological Department (IMD):
 * https://rsmcnewdelhi.imd.gov.in/images/pdf/terminology.pdf
 * https://imdpune.gov.in/Reports/forecaster_guide.pdf (section 3.2)
 */
const WEATHER_RULES: Array<(day: DayWeather) => Finding | null> = [
  ({ rain }) => {
    if (!(rain >= 64.5)) return null;
    const size = rain > 204.4 ? "Extremely heavy" : rain >= 115.6 ? "Very heavy" : "Heavy";
    return { text: `${size} rain (about ${Math.round(rain)} mm)`, serious: rain >= 115.6 };
  },
  // Kolkata has a storm forecast on over 100 days a year, so ordinary ones are
  // left out. 97 and 99 are the codes for heavy storms and heavy hail.
  ({ code, gust }) => {
    if (!(code >= 95) || !(gust >= 50 || code === 97 || code === 99)) return null;
    const detail = gust >= 50 ? ` with gusts of wind of about ${Math.round(gust)} km/h` : code === 99 ? " with hail" : "";
    return { text: `${detail ? "A" : "A heavy"} thunderstorm${detail}`, serious: false };
  },
  ({ high, hills }) =>
    high >= (hills ? 30 : 40)
      ? { text: `Very hot weather (a high of about ${Math.round(high)}°C)`, serious: high >= 45 }
      : null,
  ({ high, low, hills }) =>
    (hills ? low <= 0 : low <= 4 || high <= 16)
      ? {
          text: `Very cold weather (a low of about ${Math.round(low) || 0}°C and a high of about ${Math.round(high) || 0}°C)`,
          serious: !hills && low <= 4,
        }
      : null,
  // IMD calls fog dense at 200 metres. The forecast's own fog code starts at 1 km.
  ({ visibility }) =>
    visibility <= 200 ? { text: `${visibility <= 50 ? "Very dense" : "Dense"} fog`, serious: false } : null,
];

async function weatherNotes(place: Place, now: Date, fetchImpl: typeof fetch): Promise<CityNote[]> {
  const params = new URLSearchParams({
    latitude: place.lat.toFixed(1),
    longitude: place.lon.toFixed(1),
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max",
    hourly: "visibility",
    timezone: "Asia/Kolkata",
    // One day more than needed, for an answer cached just before midnight.
    forecast_days: "3",
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params}`;
  const { elevation, daily, hourly } = ((await getJson(url, 1800, fetchImpl)) ?? {}) as Forecast;
  const today = todayInIndia(now);
  // The service gives hours in Indian time, like "2026-12-29T06:00".
  const thisHour = new Date(now.getTime() + 5.5 * HOUR).toISOString().slice(0, 13);

  const days = [today, addDays(today, 1)].flatMap((date, offset) => {
    const index = daily?.time?.indexOf(date) ?? -1;
    if (index < 0) return [];
    const value = (list?: Array<number | null>) => list?.[index] ?? NaN;
    const visibility = (hourly?.visibility ?? []).filter((metres, hour): metres is number => {
      const time = hourly?.time?.[hour] ?? "";
      return typeof metres === "number" && time.startsWith(date) && time.slice(0, 13) >= thisHour;
    });
    const weather: DayWeather = {
      hills: (elevation ?? 0) >= HILLS_FROM_METRES,
      code: value(daily?.weather_code),
      high: value(daily?.temperature_2m_max),
      low: value(daily?.temperature_2m_min),
      rain: value(daily?.precipitation_sum),
      gust: value(daily?.wind_gusts_10m_max),
      visibility: visibility.length ? Math.min(...visibility) : NaN,
    };
    return [{ date, when: `${offset ? "tomorrow" : "today"} (${readableDate(date)})`, weather }];
  });

  return WEATHER_RULES.flatMap((rule) => {
    const hits = days.flatMap(({ date, when, weather }) => {
      const finding = rule(weather);
      return finding ? [{ date, when, ...finding }] : [];
    });
    if (hits.length === 0) return [];
    const [first, second] = hits;
    // Two days of the same weather are one thing to talk about, not two.
    const more = !second
      ? ""
      : second.text === first.text
        ? ` and ${second.when}`
        : `, then ${second.text[0].toLowerCase()}${second.text.slice(1)} ${second.when}`;
    const fact = `${first.text} is forecast in ${place.name} ${first.when}${more}`;
    return [{ kind: "weather" as const, serious: hits.some((hit) => hit.serious), date: first.date, fact }];
  });
}

/**
 * Most important first, and often empty. Never throws: if a service is slow or
 * down, its notes are left out and `complete` is false, so nobody is told that
 * all is well when it wasn't checked.
 */
export async function checkCity(place: Place, options: Options = {}): Promise<{ notes: CityNote[]; complete: boolean }> {
  const { now = new Date(), fetchImpl = fetch } = options;
  const answers = await Promise.allSettled([
    earthquakeNotes(place, now, fetchImpl),
    weatherNotes(place, now, fetchImpl),
  ]);
  const notes = answers
    .flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []))
    .sort((a, b) => Number(b.serious) - Number(a.serious))
    .slice(0, MAX_NOTES);
  return { notes, complete: answers.every((answer) => answer.status === "fulfilled") };
}

export async function cityNotes(place: Place, options: Options = {}): Promise<CityNote[]> {
  return (await checkCity(place, options)).notes;
}
