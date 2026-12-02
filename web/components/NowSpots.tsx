"use client";

import { useMemo, useState } from "react";
import { CITIES, type City } from "@/lib/cities";
import { formatUTC } from "@/lib/format";
import { verdictsFor } from "@/lib/verdict";
import type { SelectedPlace } from "./TopBar";
import { ShareSheet } from "./ShareSheet";

// "Where is it happening right now?" — the live verdict for every place in
// our list, computed in the browser from the same OVATION grid and the same
// rules as the API (lib/verdict.ts, tested against Go). No extra requests.

const ORDER: Record<string, number> = { likely: 0, possible: 1, low: 2 };

export function NowSpots({
  cells,
  forecastTime,
  onPick,
  now,
  variant = "chips",
}: {
  cells: Uint8Array | null;
  forecastTime: string | null;
  onPick: (p: SelectedPlace) => void;
  now: Date | null;
  /** "list": a ranked list with bars for the Map view's side column. */
  variant?: "chips" | "list";
}) {
  const [all, setAll] = useState(false);
  const v = useMemo(() => (cells && forecastTime ? verdictsFor<City>(cells, CITIES, new Date(forecastTime)) : null), [cells, forecastTime]);
  if (!v) return null;
  // Sort by the number we display (the better of overhead and horizon), so
  // the ranking never contradicts the percentages shown.
  const shown = (x: { overhead: number; horizon: number }) => Math.max(x.overhead, x.horizon);
  const visible = v.filter((x) => x.level in ORDER).sort((a, b) => ORDER[a.level] - ORDER[b.level] || shown(b) - shown(a));
  const strong = visible.filter((x) => x.level !== "low");
  const daylight = v.filter((x) => x.level === "not_now");
  const pick = (c: City) => onPick({ lat: Math.round(c.lat), lon: Math.round(c.lon), label: `${c.name}, ${c.region}`, tz: c.tz });

  return (
    <div className="panel nowspots">
      <div className="panel-head">
        <h3>
          {strong.length > 0
            ? `Aurora possible right now at ${strong.length} of ${CITIES.length} places`
            : visible.length > 0
              ? `Only a small chance anywhere on our list right now`
              : "Nowhere on our list has a chance right now"}
        </h3>
        <span className="place-line" style={{ marginTop: 0 }}>
          <span className="small faint">NOAA OVATION for {formatUTC(forecastTime!, now ?? undefined)} · dark-sky places only</span>
          <ShareSheet
            kind="now"
            path="/now"
            name="aurora-now"
            text={
              strong.length
                ? `Aurora possible right now in ${strong
                    .slice(0, 3)
                    .map((x) => x.place.name)
                    .join(", ")}${strong.length > 3 ? ` and ${strong.length - 3} more` : ""} (NOAA model). Live map:`
                : "Where the aurora is right now, from NOAA's live model:"
            }
            defaultFormat="square"
          />
        </span>
      </div>
      {variant === "list" && visible.length > 0 ? (
        <>
          <ol className="spot-list">
            {(all ? visible : visible.slice(0, 8)).map((x, i) => {
              const p = Math.max(x.overhead, x.horizon);
              return (
                <li key={x.place.slug}>
                  <button type="button" className={`spot-row lvl-${x.level}`} onClick={() => pick(x.place)}>
                    <span className="spot-rank">{i + 1}</span>
                    <span className="spot-name">
                      <b>{x.place.name}</b>
                      <small>{x.place.region}</small>
                    </span>
                    <span className="spot-bar" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, p * 2)}%` }} />
                    </span>
                    <span className="spot-pct">
                      {p}%<small>{x.level === "low" ? "small" : x.level}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="place-line" style={{ marginTop: 8, justifyContent: "space-between" }}>
            {visible.length > 8 ? (
              <button type="button" className="linkish" onClick={() => setAll(!all)}>
                {all ? "Show fewer" : `Show all ${visible.length}`}
              </button>
            ) : (
              <span />
            )}
            <a href="/now" className="small">
              Full list page →
            </a>
          </div>
        </>
      ) : visible.length > 0 ? (
        <div className="place-line" style={{ marginTop: 0 }}>
          {visible.slice(0, 18).map((x) => (
            <button key={x.place.slug} type="button" className={`button spot lvl-${x.level}`} onClick={() => pick(x.place)}>
              <span className="dot" aria-hidden="true" />
              {x.place.name}
              <span className="faint mono">{Math.max(x.overhead, x.horizon)}%</span>
              <span className="visually-hidden">{x.level === "low" ? "small chance" : x.level}</span>
            </button>
          ))}
          {visible.length > 18 && <span className="small faint">+{visible.length - 18} more</span>}
        </div>
      ) : (
        <p className="small muted">The model shows no aurora reaching any of our places under a dark sky.</p>
      )}
      {daylight.length > 0 && (
        <p className="small faint" style={{ marginTop: 10 }}>
          Active but in daylight or twilight (not visible now):{" "}
          {daylight
            .slice(0, 8)
            .map((x) => x.place.name)
            .join(", ")}
          {daylight.length > 8 ? ` +${daylight.length - 8}` : ""}.
        </p>
      )}
    </div>
  );
}
