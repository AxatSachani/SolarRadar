"use client";

import { CITIES } from "@/lib/cities";
import type { Decision } from "@/lib/decision";
import type { Place } from "@/lib/types";
import { ShareSheet } from "./ShareSheet";

// Share this place's live card. City places link to the city page; any other
// place to /at/<lat>/<lon> (whole degrees, ~100 km — the precision we use
// everywhere) with the label the visitor chose.
const WORD = { go: "GO", maybe: "MAYBE", stay: "stay in" } as const;

export function placeShare(place: Place): { name: string; path: string; query: Record<string, string> } {
  const city = CITIES.find((c) => Math.round(c.lat) === place.lat && Math.round(c.lon) === place.lon && place.label.startsWith(c.name));
  const name = city?.name ?? place.label.split("(")[0].split(",")[0].trim().slice(0, 40);
  return {
    name,
    path: city ? `/aurora/${city.slug}` : `/at/${place.lat}/${place.lon}?n=${encodeURIComponent(name)}`,
    query: city ? { city: city.slug } : { lat: String(place.lat), lon: String(place.lon), label: name },
  };
}

export function placeCaption(name: string, call: Decision | null, best?: string | null) {
  if (!call) return `Aurora forecast for ${name}, live from NOAA data:`;
  return `Aurora tonight in ${name}: ${WORD[call.call]}. ${call.title}.${best && call.call !== "stay" ? ` Best hour ${best}.` : ""} Live:`;
}

export function ShareButton({
  place,
  call,
  best,
  label,
  className,
}: {
  place: Place;
  call: Decision | null;
  best?: string | null;
  label?: string;
  className?: string;
}) {
  const s = placeShare(place);
  return <ShareSheet kind="place" query={s.query} path={s.path} name={s.name} text={placeCaption(s.name, call, best)} label={label} className={className} />;
}
