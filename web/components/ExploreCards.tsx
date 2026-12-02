"use client";

import { useMemo } from "react";
import type { Now, OutlookResponse } from "@/lib/types";
import type { Route, ViewId } from "@/lib/views";
import { hashFor } from "@/lib/views";
import { bestNightIndex } from "@/lib/nights";
import { CITIES, type City } from "@/lib/cities";
import { verdictsFor } from "@/lib/verdict";
import { fmtClock, kpThirds, nightName, relativeTime } from "@/lib/format";
import { ViewIcon } from "./ViewIcon";

// Wayfinding under the Tonight view: one card per category, each showing a
// live headline value (with its time) so people see why it's worth a tap.
// Every value comes from data already on the page; missing data says so.

type Card = { view: ViewId; sub?: Route["sub"]; title: string; value: string; line: string; tone?: "good" | "alert" };

export function ExploreCards({
  data,
  outlook,
  cells,
  forecastTime,
  tz,
  now,
  onRoute,
}: {
  data: Now;
  outlook: OutlookResponse | null;
  cells: Uint8Array | null;
  forecastTime: string | null;
  tz?: string;
  now: Date | null;
  onRoute: (r: Route) => void;
}) {
  const spots = useMemo(() => {
    if (!cells || !forecastTime) return null;
    const v = verdictsFor<City>(cells, CITIES, new Date(forecastTime));
    return {
      possible: v.filter((x) => x.level === "likely" || x.level === "possible").length,
      any: v.filter((x) => x.level === "likely" || x.level === "possible" || x.level === "low").length,
    };
  }, [cells, forecastTime]);

  const cards: Card[] = [];

  // Plan
  const bi = outlook ? bestNightIndex(outlook.nights, outlook.clouds?.nights ?? null) : -1;
  const bn = bi >= 0 && outlook ? outlook.nights[bi] : null;
  cards.push({
    view: "plan",
    title: "Plan",
    value: !outlook
      ? "Pick a place"
      : bn?.best && bn.best.level !== "unlikely" && bn.best.level !== "daylight"
        ? nightName(bn.date, outlook.nights[0].date)
        : "No good night",
    line: !outlook
      ? "Search a town to plan the next 3 nights and 4 weeks"
      : bn?.best && bn.best.level !== "unlikely" && bn.best.level !== "daylight"
        ? `peak Kp ${kpThirds(bn.best.kp)} from ${fmtClock(bn.best.start, tz)} · then the next 4 weeks`
        : "in the next 3 nights here · see the 4-week outlook",
    tone: bn?.best && (bn.best.level === "good" || bn.best.level === "possible") ? "good" : undefined,
  });

  // Map
  cards.push({
    view: "map",
    title: "Live map",
    value: spots ? (spots.possible > 0 ? `${spots.possible} places` : spots.any > 0 ? `${spots.any} faint` : "Quiet") : "Model unavailable",
    line: spots
      ? spots.possible > 0
        ? "with aurora possible and a dark sky now"
        : spots.any > 0
          ? "places with a low chance now"
          : "no listed place has a chance now"
      : "NOAA OVATION isn't answering",
    tone: spots && spots.possible > 0 ? "good" : undefined,
  });

  // CME (only when one is coming)
  const cme = (data.cmes?.earthDirected ?? [])
    .filter((c) => c.earthArrival && now && Date.parse(c.earthArrival) > now.getTime())
    .sort((a, b) => Date.parse(a.earthArrival!) - Date.parse(b.earthArrival!))[0];
  if (cme && now) {
    const h = Math.round((Date.parse(cme.earthArrival!) - now.getTime()) / 3600_000);
    cards.push({ view: "space", sub: "cme", title: "CME incoming", value: `${h} h`, line: "to modeled arrival (±10 h) · NASA WSA-Enlil", tone: "alert" });
  }

  // Space weather
  const sw = data.solarWind;
  cards.push({
    view: "space",
    sub: "chain",
    title: "Space weather",
    value: sw.bzGsm != null ? `Bz ${sw.bzGsm > 0 ? "+" : ""}${sw.bzGsm.toFixed(1)} nT` : "Unavailable",
    line:
      sw.bzGsm != null && sw.speed != null
        ? `${sw.bzGsm < 0 ? "south — good for aurora" : "north — quiet"} · wind ${Math.round(sw.speed)} km/s${sw.magTime && now ? ` · ${relativeTime(sw.magTime, now)}` : ""}`
        : "solar wind data unavailable",
    tone: sw.bzGsm != null && sw.bzGsm <= -5 ? "good" : undefined,
  });

  // Forecast
  const mx = data.kpOutlook.max24h;
  cards.push({
    view: "forecast",
    title: "Forecast",
    value: mx ? `Kp ${kpThirds(mx.kp)}` : "Unavailable",
    line: mx ? `NOAA's highest in the next 24 h${mx.kp >= 5 ? ` · G${Math.min(5, Math.floor(mx.kp) - 4)} storm level` : ""}` : "NOAA forecast unavailable",
    tone: mx && mx.kp >= 5 ? "alert" : undefined,
  });

  return (
    <section className="section explore" aria-labelledby="h-explore">
      <h2 id="h-explore" className="label">
        Explore
      </h2>
      <div className="explore-grid">
        {cards.map((c) => (
          <a
            key={c.title}
            className={`explore-card cat-${c.view} ${c.tone ?? ""}`}
            href={hashFor({ view: c.view, sub: c.sub })}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onRoute({ view: c.view, sub: c.sub });
            }}
          >
            <span className="explore-top">
              <ViewIcon id={c.view} size={16} />
              {c.title}
              <span className="explore-go" aria-hidden="true">
                →
              </span>
            </span>
            <strong className="explore-value">{c.value}</strong>
            <span className="explore-line">{c.line}</span>
          </a>
        ))}
      </div>
      <nav className="explore-more" aria-label="More pages">
        <a href="/now">Where is the aurora right now? →</a>
        <a href="/aurora">Aurora by city →</a>
        <a href="/learn">Learn: Kp, Bz and how forecasts work →</a>
      </nav>
    </section>
  );
}
