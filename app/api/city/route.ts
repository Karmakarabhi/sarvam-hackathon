import { checkCity, cleanPlace, searchPlaces } from "@/lib/city";

/** Places matching what someone typed, for choosing Maa's city. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q") ?? "";
  try {
    return Response.json({ places: await searchPlaces(query) });
  } catch (error) {
    console.error("Could not search for a city", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "The city search isn't working right now. Try again in a minute." }, { status: 502 });
  }
}

/** What is worth raising from that city today. Usually nothing. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const place = cleanPlace(body?.place);
  if (!place) return Response.json({ error: "Choose the city again." }, { status: 400 });
  return Response.json(await checkCity(place));
}
