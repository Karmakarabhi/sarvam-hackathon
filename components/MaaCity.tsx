"use client";

import { useEffect, useState } from "react";
import type { CityNote, Place } from "@/lib/city";
import { findCity, loadCityNotes, readCity, storeCity } from "@/lib/city-client";

const NOT_CHECKED = "Not all weather and earthquake news could be checked right now. Look again in a few minutes.";

/** Something to ask about from Maa's own city, even before the first recap. */
export function MaaCity() {
  const [place, setPlace] = useState<Place | null>(null);
  const [notes, setNotes] = useState<CityNote[] | null>(null);
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => setPlace(readCity()), []);

  useEffect(() => {
    if (!place) return;
    let current = true;
    setNotes(null);
    setProblem("");
    loadCityNotes(place).then(
      (found) => {
        if (!current) return;
        // "Nothing unusual" is only said when everything was really checked.
        if (found.complete || found.notes.length > 0) setNotes(found.notes);
        if (!found.complete) setProblem(NOT_CHECKED);
      },
      () => current && setProblem(NOT_CHECKED),
    );
    return () => {
      current = false;
    };
  }, [place]);

  async function search() {
    if (query.trim().length < 2) return;
    setBusy(true);
    setProblem("");
    setChoices(null);
    try {
      const found = await findCity(query);
      setChoices(found);
      if (found.length === 0) setProblem("No city found. Try its name in English, or a bigger town nearby.");
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : "The city couldn't be found. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function choose(next: Place | null) {
    storeCity(next);
    setPlace(next);
    setNotes(null);
    setChoices(null);
    setQuery("");
    setProblem("");
  }

  const quakes = notes?.some((note) => note.kind === "earthquake");

  return (
    <section className="maa-city" aria-label="Maa's city">
      {place ? (
        <>
          <div className="maa-city-head">
            <h3>From {place.name}</h3>
            <button type="button" className="plain" onClick={() => choose(null)}>
              Change city
            </button>
          </div>
          {notes === null && !problem && <p role="status">Checking {place.name}&hellip;</p>}
          {notes?.length === 0 && <p>Nothing unusual today or tomorrow.</p>}
          {notes && notes.length > 0 && (
            <>
              <ul className="facts">
                {notes.map((note) => (
                  <li key={note.fact}>{note.fact}.</li>
                ))}
              </ul>
              <p className="maa-city-ask">Ask Maa how things are there.</p>
            </>
          )}
          <p className="field-hint">
            <a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a> (
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, summarised).
            {quakes && " Earthquakes: U.S. Geological Survey."} Place names from GeoNames.
          </p>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <label className="field phone-field">
            <span>Which city does Maa live in?</span>
            <input value={query} maxLength={60} placeholder="Kolkata" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button type="submit" className="plain" disabled={busy || query.trim().length < 2}>
            {busy ? "Looking\u2026" : "Find city"}
          </button>
          {choices && choices.length > 0 && (
            <ul className="city-choices">
              {choices.map((choice) => (
                <li key={`${choice.lat},${choice.lon}`}>
                  <button type="button" className="plain" onClick={() => choose(choice)}>
                    {[choice.name, choice.region].filter(Boolean).join(", ")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="field-hint">
            You&rsquo;ll hear about fog, heavy rain or an earthquake there. Saved only on this device.
          </p>
        </form>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
