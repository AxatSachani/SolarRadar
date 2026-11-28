"use client";

import { useRef } from "react";
import { kpThirds } from "@/lib/format";
import { useResource } from "@/lib/useResource";
import { MoonIcon } from "./ui";
import { ShareSheet } from "./ShareSheet";
import { placeShare } from "./ShareButton";

// Plan a trip: NOAA's 27-day outlook (largest Kp per day, driven mostly by the
// Sun's 27-day rotation) against this place's darkness, moonlight and the Kp
// it needs. A ranking aid weeks ahead — far less certain than the 3-night view.

type MN = { date: string; maxKp: number; darkHours: number; moonIllumination: number; moonUpHours: number; level: string; score: number };
type R = { status: string; issued: string | null; kpNeeded: number; reachable: boolean; nights: MN[] };

const WORD: Record<string, string> = { good: "good", possible: "possible", camera: "camera", unlikely: "unlikely", daylight: "no dark" };

export function MonthPlanner({ lat, lon, label }: { lat: number; lon: number; label: string }) {
  const lazy = useRef<HTMLDivElement>(null);
  const r = useResource<R>(`/v1/aurora/month?lat=${lat}&lon=${lon}`, { every: 6 * 3600_000, lazyRef: lazy });
  const d = r.data;
  const nights = d?.nights ?? [];
  const maxScore = nights.reduce((m, n) => Math.max(m, n.score), 0);
  const top = [...nights].filter((n) => n.score > 0.15).sort((a, b) => b.score - a.score).slice(0, 3);
  const rank = new Map(top.map((n, i) => [n.date, i + 1]));
  const lead = nights.length ? (new Date(nights[0].date + "T00:00:00Z").getUTCDay() + 6) % 7 : 0;

  return (
    <div className="panel" ref={lazy}>
      <div className="panel-head">
        <h3>Best nights in the next 4 weeks for {label.split(",")[0]}</h3>
        <span className="place-line" style={{ marginTop: 0 }}>
          {d?.issued && <span className="chip">NOAA 27-day outlook, issued {d.issued.slice(0, 10)}</span>}
          {top.length > 0 && (
            <ShareSheet
              kind="month"
              {...(() => {
                const ps = placeShare({ lat, lon, label });
                return {
                  query: ps.query,
                  path: ps.path,
                  name: `${ps.name}-month`,
                  text: `Best aurora nights in ${ps.name} in the next 4 weeks: ${top.map((n) => new Date(`${n.date}T12:00:00Z`).toUTCString().slice(0, 11).replace(",", "")).join(", ")} (NOAA long-range outlook, low skill). Plan:`,
                };
              })()}
              defaultFormat="square"
              label="Share best nights"
            />
          )}
        </span>
      </div>
      {!d ? (
        <p className="small muted">{r.error ? "Unavailable right now." : "Loading…"}</p>
      ) : nights.length === 0 ? (
        <p className="small muted">NOAA&apos;s 27-day outlook is unavailable right now.</p>
      ) : (
        <>
          {top.length > 0 ? (
            <p style={{ marginBottom: 10 }}>
              Best bets:{" "}
              {top.map((n, i) => (
                <span key={n.date}>
                  {i > 0 && " · "}
                  <strong>{new Date(n.date + "T12:00:00Z").toUTCString().slice(0, 11)}</strong> (Kp {n.maxKp}, Moon{" "}
                  {Math.round(n.moonIllumination * 100)}%)
                </span>
              ))}
              . This place needs ≈ Kp {d.reachable ? kpThirds(d.kpNeeded) : ">9"}.
            </p>
          ) : (
            <p className="small muted" style={{ marginBottom: 10 }}>
              No night in NOAA&apos;s outlook reaches the ≈ Kp {d.reachable ? kpThirds(d.kpNeeded) : ">9"} this place needs. Storms
              from CMEs can still arrive with 1–3 days&apos; notice — turn on alerts.
            </p>
          )}
          <div className="cal" role="table" aria-label="Aurora outlook calendar for the next 4 weeks">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => (
              <div key={x} className="head" role="columnheader">
                {x}
              </div>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <div key={`x${i}`} />
            ))}
            {nights.map((n) => (
              <div
                key={n.date}
                role="cell"
                className={`day mday lvl-${n.level} ${rank.has(n.date) ? "top" : ""}`}
                style={{ ["--s" as string]: maxScore > 0 ? Math.max(0, n.score) / maxScore : 0 }}
                title={`${n.date}: NOAA largest Kp ${n.maxKp} (needs ${kpThirds(d.kpNeeded)}), ${n.darkHours} h dark, Moon ${Math.round(n.moonIllumination * 100)}% up ${n.moonUpHours} h`}
              >
                <span className="d">
                  {new Date(n.date + "T00:00:00Z").toUTCString().slice(5, 11)}
                  {rank.has(n.date) && <b className="rank">#{rank.get(n.date)}</b>}
                </span>
                <span className="k">Kp {n.maxKp}</span>
                <span className="m">
                  <MoonIcon illumination={n.moonIllumination} waxing={false} size={11} /> {Math.round(n.moonIllumination * 100)}% ·{" "}
                  {WORD[n.level]}
                </span>
                <span className="mscore" aria-hidden="true">
                  <i />
                </span>
              </div>
            ))}
          </div>
          <p className="provenance" style={{ marginTop: 8 }}>
            Shading and the bar under each day = its ranking score (Kp level vs this place × hours of darkness × how much moonlight falls
            in them), relative to the best day here. NOAA&apos;s 27-day outlook
            repeats the Sun&apos;s last rotation; treat it as a hint for planning, then use the 3-night view as the date nears.
          </p>
        </>
      )}
    </div>
  );
}
