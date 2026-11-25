"use client";

import { useState } from "react";
import { CITIES } from "@/lib/cities";
import type { Place } from "@/lib/types";

// Share this place's live forecast: the system share sheet on phones, or copy
// the link. City links get the city page (with its live share image).
export function ShareButton({ place, headline }: { place: Place; headline?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const city = CITIES.find((c) => Math.round(c.lat) === place.lat && Math.round(c.lon) === place.lon && place.label.startsWith(c.name));
  const share = async () => {
    const name = place.label.split("(")[0].trim().slice(0, 60);
    const url = city
      ? `${location.origin}/aurora/${city.slug}`
      : `${location.origin}/?lat=${place.lat}&lon=${place.lon}&label=${encodeURIComponent(name)}`;
    const text = `${headline ?? "Aurora forecast"} — ${place.label.split("(")[0].trim()} · SolarRadar`;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: "SolarRadar aurora forecast", text, url });
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setMsg("Link copied");
        setTimeout(() => setMsg(null), 2500);
      }
    } catch (e) {
      // Only a cancelled share sheet is silent; anything else gets feedback.
      if ((e as Error)?.name === "AbortError") return;
      setMsg("Couldn't copy — copy the address bar");
      setTimeout(() => setMsg(null), 4000);
    }
  };
  return (
    <button className="button ghost" type="button" onClick={share} aria-live="polite">
      ↗ {msg ?? "Share"}
    </button>
  );
}
