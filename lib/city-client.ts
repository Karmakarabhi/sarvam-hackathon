import type { CityNote, Place } from "./city";

const KEY = "call-maa:maa-city";

/** Where Maa lives, kept only in this browser. */
export function readCity(): Place | null {
  try {
    const place = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Place | null;
    return place && typeof place.name === "string" && typeof place.lat === "number" ? place : null;
  } catch {
    return null;
  }
}

export function storeCity(place: Place | null): void {
  try {
    if (place) window.localStorage.setItem(KEY, JSON.stringify(place));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Private mode may block storage; the choice still works for this visit.
  }
}

async function readBody(response: Response): Promise<{ places?: Place[]; notes?: CityNote[]; complete?: boolean }> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? "The city couldn't be checked. Try again in a minute.");
  return body;
}

export async function findCity(query: string): Promise<Place[]> {
  return (await readBody(await fetch(`/api/city?q=${encodeURIComponent(query)}`))).places ?? [];
}

export async function loadCityNotes(place: Place): Promise<{ notes: CityNote[]; complete: boolean }> {
  const response = await fetch("/api/city", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ place }),
  });
  const { notes = [], complete = false } = await readBody(response);
  return { notes, complete };
}
