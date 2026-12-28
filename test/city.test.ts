import assert from "node:assert/strict";
import { test } from "node:test";
import { cityNotes, cleanPlace, searchPlaces, type Place } from "../lib/city.ts";

const KOLKATA: Place = { name: "Kolkata", region: "West Bengal", lat: 22.56263, lon: 88.36304 };
// 10:00 on Monday 28 December 2026 in India.
const NOW = new Date("2026-12-28T04:30:00Z");
const TODAY = "2026-12-28";
const TOMORROW = "2026-12-29";

type Day = Partial<{ code: number; high: number; low: number; rain: number; gust: number; visibility: number | null }>;
type Quake = { mag: number; km: number; hoursAgo?: number; where?: string };

const forecast = (days: Day[], elevation = 11) => {
  const dates = [TODAY, TOMORROW, "2026-12-30"];
  const pick = (key: keyof Day, usual: number) => dates.map((_, index) => days[index]?.[key] ?? usual);
  return {
    elevation,
    daily: {
      time: dates,
      weather_code: pick("code", 1),
      temperature_2m_max: pick("high", 26),
      temperature_2m_min: pick("low", 18),
      precipitation_sum: pick("rain", 0),
      wind_gusts_10m_max: pick("gust", 15),
    },
    hourly: {
      time: dates.flatMap((date) => [`${date}T05:00`, `${date}T12:00`]),
      visibility: dates.flatMap((_, index) => [days[index]?.visibility ?? 20_000, 20_000]),
    },
  };
};

const quakes = (list: Quake[]) => ({
  features: list.map(({ mag, km, hoursAgo = 5, where = "10 km N of Testpur, India" }) => ({
    properties: { mag, place: where, time: NOW.getTime() - hoursAgo * 3_600_000 },
    // One degree of latitude is about 111.2 km.
    geometry: { coordinates: [KOLKATA.lon, KOLKATA.lat + km / 111.2, 10] },
  })),
});

function fakeFetch(answers: { weather?: unknown; quakes?: unknown }) {
  const urls: URL[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(url);
    const answer = url.hostname === "earthquake.usgs.gov" ? answers.quakes : answers.weather;
    if (answer === undefined) throw new TypeError("fetch failed");
    if (answer instanceof Response) return answer;
    return Response.json(answer);
  }) as typeof fetch;
  return { fetchImpl, urls };
}

const notesFor = (days: Day[], list: Quake[] = [], elevation?: number) =>
  cityNotes(KOLKATA, { now: NOW, fetchImpl: fakeFetch({ weather: forecast(days, elevation), quakes: quakes(list) }).fetchImpl });

test("an ordinary day has nothing to raise", async () => {
  assert.deepEqual(await notesFor([{}, {}]), []);
  assert.deepEqual(await notesFor([{ code: 95, gust: 35, rain: 30 }, { code: 96, high: 38 }]), []);
  assert.deepEqual(await notesFor([{ code: 45, visibility: 600 }, { code: 45, visibility: 300 }]), []);
});

test("notable weather is stated with its day", async () => {
  assert.deepEqual(await notesFor([{}, { visibility: 150 }]), [
    {
      kind: "weather",
      serious: false,
      date: TOMORROW,
      fact: "Dense fog is forecast in Kolkata tomorrow (Tuesday, 29 December 2026)",
    },
  ]);
  const cases: Array<[Day, string, boolean]> = [
    [{ rain: 64.5 }, "Heavy rain (about 65 mm)", false],
    [{ rain: 115.6 }, "Very heavy rain (about 116 mm)", true],
    [{ rain: 210 }, "Extremely heavy rain (about 210 mm)", true],
    [{ code: 95, gust: 58 }, "A thunderstorm with gusts of wind of about 58 km/h", false],
    [{ code: 99 }, "A thunderstorm with hail", false],
    [{ code: 97 }, "A heavy thunderstorm", false],
    [{ high: 41.2 }, "Very hot weather (a high of about 41°C)", false],
    [{ high: 45 }, "Very hot weather (a high of about 45°C)", true],
    [{ high: 15.8, low: 8 }, "Very cold weather (a low of about 8°C and a high of about 16°C)", false],
    [{ high: 19, low: 3.6 }, "Very cold weather (a low of about 4°C and a high of about 19°C)", true],
  ];
  for (const [day, text, serious] of cases) {
    const notes = await notesFor([day]);
    assert.equal(notes.length, 1, text);
    assert.equal(notes[0].fact, `${text} is forecast in Kolkata today (Monday, 28 December 2026)`);
    assert.equal(notes[0].serious, serious, text);
  }
});

test("limits just missed stay quiet", async () => {
  assert.deepEqual(await notesFor([{ rain: 64.4 }, { high: 39.9 }]), []);
  assert.deepEqual(await notesFor([{ code: 95, gust: 49 }, { high: 16.1, low: 4.1 }]), []);
  assert.deepEqual(await notesFor([{ gust: 60 }, { visibility: 201 }]), []);
});

test("the day after tomorrow and fog that has already passed are ignored", async () => {
  assert.deepEqual(await notesFor([{}, {}, { rain: 150 }]), []);
  assert.deepEqual(await notesFor([{ visibility: 100 }]), []);
});

test("the same weather on both days is one note", async () => {
  const [note, ...rest] = await notesFor([{ rain: 80 }, { rain: 130 }]);
  assert.deepEqual(rest, []);
  assert.equal(note.date, TODAY);
  assert.equal(note.serious, true);
  assert.equal(
    note.fact,
    "Heavy rain (about 80 mm) is forecast in Kolkata today (Monday, 28 December 2026), then very heavy rain (about 130 mm) tomorrow (Tuesday, 29 December 2026)",
  );
  const [same] = await notesFor([{ high: 42 }, { high: 42 }]);
  assert.match(same.fact, /today \(Monday, 28 December 2026\) and tomorrow \(Tuesday, 29 December 2026\)$/);
});

test("hill towns have their own limits for heat and cold", async () => {
  assert.deepEqual(await notesFor([{ high: 10, low: 2 }], [], 2000), []);
  assert.match((await notesFor([{ high: 6, low: -0.3 }], [], 2000))[0].fact, /a low of about 0°C and a high of about 6°C/);
  assert.match((await notesFor([{ high: 31 }], [], 2000))[0].fact, /^Very hot weather/);
});

test("an earthquake counts only if it is recent, large and near enough", async () => {
  const quiet: Quake[] = [
    { mag: 4.4, km: 20 },
    { mag: 4.6, km: 200 },
    { mag: 5.6, km: 350 },
    { mag: 6.6, km: 700 },
    { mag: 6, km: 50, hoursAgo: 49 },
  ];
  assert.deepEqual(await notesFor([], quiet), []);
  assert.deepEqual(await notesFor([], [{ mag: 5.6, km: 238, hoursAgo: 20, where: "69 km WNW of Mangan, India" }]), [
    {
      kind: "earthquake",
      serious: false,
      date: "2026-12-27",
      fact: "A magnitude 5.6 earthquake was recorded at 69 km WNW of Mangan, India, about 240 km from Kolkata, yesterday (Sunday, 27 December 2026)",
    },
  ]);
  for (const quake of [{ mag: 4.8, km: 40 }, { mag: 5.5, km: 140 }, { mag: 7, km: 290 }, { mag: 7.8, km: 480 }]) {
    assert.equal((await notesFor([], [quake]))[0].serious, true, `${quake.mag} at ${quake.km} km`);
  }
});

test("aftershocks don't push out other notes", async () => {
  const list = [{ mag: 5.8, km: 250 }, { mag: 4.6, km: 140 }, { mag: 4.9, km: 60 }];
  const notes = await notesFor([{ rain: 70 }], list);
  assert.deepEqual(notes.map((note) => note.kind), ["earthquake", "weather"]);
  assert.match(notes[0].fact, /^A magnitude 4\.9/);
});

test("serious notes come first and there are at most three", async () => {
  const day = { rain: 120, code: 95, gust: 60, high: 41 };
  const notes = await notesFor([day, { visibility: 40 }], [{ mag: 4.6, km: 140 }]);
  assert.equal(notes.length, 3);
  assert.match(notes[0].fact, /^Very heavy rain/);
  assert.equal(notes[1].kind, "earthquake");
});

test("one broken service doesn't hide the other", async () => {
  const weather = forecast([{ rain: 70 }]);
  const list = quakes([{ mag: 5, km: 50 }]);
  const kinds = async (answers: { weather?: unknown; quakes?: unknown }) =>
    (await cityNotes(KOLKATA, { now: NOW, fetchImpl: fakeFetch(answers).fetchImpl })).map((note) => note.kind);
  assert.deepEqual(await kinds({ weather }), ["weather"]);
  assert.deepEqual(await kinds({ quakes: list }), ["earthquake"]);
  assert.deepEqual(await kinds({ weather: new Response("busy", { status: 503 }), quakes: list }), ["earthquake"]);
  assert.deepEqual(await kinds({}), []);
  for (const odd of [null, {}, { features: null, daily: null }, { features: [null], daily: { time: [TODAY] } }]) {
    assert.deepEqual(await kinds({ weather: odd, quakes: odd }), []);
  }
});

test("a service that never answers is given up on", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const fetchImpl = (() => new Promise(() => {})) as unknown as typeof fetch;
  const waiting = cityNotes(KOLKATA, { now: NOW, fetchImpl });
  context.mock.timers.tick(4_000);
  assert.deepEqual(await waiting, []);
});

test("only rounded coordinates are sent out", async () => {
  const { fetchImpl, urls } = fakeFetch({ weather: forecast([]), quakes: quakes([]) });
  await cityNotes(KOLKATA, { now: NOW, fetchImpl });
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.equal(url.searchParams.get("latitude"), "22.6");
    assert.equal(url.searchParams.get("longitude"), "88.4");
    assert.ok(!url.href.includes("Kolkata,") && !url.href.includes("West"));
  }
});

test("a place from the browser is checked", () => {
  assert.deepEqual(cleanPlace({ name: "  Siliguri \n", region: "West Bengal", lat: 26.7, lon: 88.4, extra: 1 }), {
    name: "Siliguri",
    region: "West Bengal",
    lat: 26.7,
    lon: 88.4,
  });
  assert.equal(cleanPlace({ name: "শিলিগুড়ি", lat: 26.7, lon: 88.4 })?.name, "শিলিগুড়ি");
  assert.equal(cleanPlace({ name: `<b>"${"x".repeat(200)}`, lat: 26.7, lon: 88.4 })?.name.length, 60);
  const bad = [
    null,
    undefined,
    "Kolkata",
    { name: "", lat: 22, lon: 88 },
    { name: "<>", lat: 22, lon: 88 },
    { name: "Kolkata", lat: "22", lon: 88 },
    { name: "Kolkata", lat: NaN, lon: 88 },
    { name: "London", lat: 51.5, lon: -0.1 },
  ];
  for (const value of bad) assert.equal(cleanPlace(value), null);
});

test("city search puts Indian places first and leaves out far ones", async () => {
  const town = (name: string, admin1: string, country_code: string, population = 0, feature_code = "PPL") => ({
    name,
    admin1,
    country_code,
    country: country_code === "IN" ? "India" : "Bangladesh",
    population,
    feature_code,
    latitude: country_code === "US" ? 44.9 : 24,
    longitude: country_code === "US" ? -123 : 90,
  });
  const indian = [
    town("Dhakuria", "West Bengal", "IN", 900),
    town("Dhāka", "Bihar", "IN", 30),
    town("Dhaka", "Bihar", "IN", 10),
    town("Dhaka Airport", "Bihar", "IN", 0, "AIRP"),
  ];
  const everywhere = [town("Dhaka", "Dhaka Division", "BD", 10_000_000), town("Dhaka", "Oregon", "US", 5)];
  const asked: URL[] = [];
  const fetchImpl = (async (input: string) => {
    const url = new URL(input);
    asked.push(url);
    return Response.json({ results: url.searchParams.has("countryCode") ? indian : everywhere });
  }) as unknown as typeof fetch;

  const places = await searchPlaces(" dhaka ", fetchImpl);
  assert.deepEqual(
    places.map((place) => `${place.name}, ${place.region}`),
    ["Dhaka, Bihar", "Dhaka, Dhaka Division, Bangladesh", "Dhakuria, West Bengal"],
  );

  asked.length = 0;
  await searchPlaces("Calcutta", fetchImpl);
  await searchPlaces("শিলিগুড়ি", fetchImpl);
  assert.deepEqual(asked.map((url) => url.searchParams.get("name")), ["Kolkata", "Kolkata", "Siliguri", "Siliguri"]);

  asked.length = 0;
  assert.deepEqual(await searchPlaces(" k ", fetchImpl), []);
  assert.equal(asked.length, 0);
  await assert.rejects(searchPlaces("Kolkata", (async () => new Response("", { status: 500 })) as typeof fetch));
});
