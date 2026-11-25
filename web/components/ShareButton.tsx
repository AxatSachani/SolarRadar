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
    const url = city ? `${location.origin}/aurora/${city.slug}` : `${location.origin}/?lat=${place.lat}&lon=${place.lon}`;
    const text = `${headline ?? "Aurora forecast"} — ${place.label.split("(")[0].trim()} · SolarRadar`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "SolarRadar aurora forecast", text, url });
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setMsg("Link copied");
        setTimeout(() => setMsg(null), 2500);
      }
    } catch {
      /* user cancelled the share sheet */
    }
  };
  return (
    <button className="button ghost" type="button" onClick={share} aria-live="polite">
      ↗ {msg ?? "Share"}
    </button>
  );
}
