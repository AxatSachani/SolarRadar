"use client";

import { useRef } from "react";
import { formatLat, formatLon, kpThirds } from "@/lib/format";
import { useResource } from "@/lib/useResource";
import type { SelectedPlace } from "./TopBar";

// "Where are clearer skies within a drive?" — Open-Meteo cloud forecasts for
// 13 points around the place (one request, cached), each with the live aurora
// verdict and the Kp it needs. The server only recommends a point that is at
// least 20 percentage points clearer; unknown clouds never win.

type P = {
  lat: number;
  lon: number;
  km: number;
  bearing: number;
  compass: string;
  cloudNow: number | null;
  cloudDark: number | null;
  kpNeeded: number;
  reachable: boolean;
  level?: string;
  overhead: number;
  horizon: number;
  isCenter: boolean;
};
type R = { status: "ok" | "unavailable"; lat: number; lon: number; window: string; points: P[]; best: number | null; model: string };

const LEVEL_WORD: Record<string, string> = { likely: "likely", possible: "possible", low: "small chance", unlikely: "unlikely", not_now: "too bright" };

// Miles where people think in miles (US, UK, Liberia, Myanmar).
function prefersMiles() {
  if (typeof navigator === "undefined") return false;
  return /-(US|GB|LR|MM)$/i.test(navigator.language);
}

export function ClearSkies({ place, onPick }: { place: SelectedPlace; onPick: (p: SelectedPlace) => void }) {
  const miles = prefersMiles();
  const dist = (km: number) => (miles ? `${Math.round(km * 0.621371)} mi` : `${km} km`);
  const lazy = useRef<HTMLDivElement>(null);
  const r = useResource<R>(`/v1/sky/nearby?lat=${place.lat}&lon=${place.lon}`, { every: 30 * 60_000, lazyRef: lazy });
  const d = r.data;
  const center = d?.points.find((p) => p.isCenter) ?? null;
  const best = d && d.best != null ? d.points[d.best] : null;

  // Lay the points out on a compass grid by bearing and distance.
  const S = 220;
  const maxKm = Math.max(1, ...(d?.points.map((p) => p.km) ?? [1]));
  const pos = (p: P) => {
    const rr = (p.km / maxKm) * (S / 2 - 26);
    const a = (p.bearing * Math.PI) / 180;
    return { x: S / 2 + rr * Math.sin(a), y: S / 2 - rr * Math.cos(a) };
  };

  return (
    <div className="panel" ref={lazy}>
      <div className="panel-head">
        <h3>Clearer skies within a drive?</h3>
        <span className="small faint">{d?.status === "ok" ? `cloud cover over ${d.window} · ${d.model}` : ""}</span>
      </div>
      {!d ? (
        <p className="small muted">{r.error ? "Cloud forecasts are unavailable right now." : "Checking cloud forecasts around you…"}</p>
      ) : d.status !== "ok" || !center ? (
        <p className="small muted">Cloud forecasts around this place are unavailable right now. Try again later.</p>
      ) : (
        <div className="clear-grid">
          <svg viewBox={`0 0 ${S} ${S}`} width="100%" style={{ maxWidth: 260 }} role="img" aria-label="Cloud cover forecast at points around you">
            <circle cx={S / 2} cy={S / 2} r={S / 2 - 6} fill="none" stroke="var(--line-2)" />
            <circle cx={S / 2} cy={S / 2} r={(S / 2 - 26) / 2} fill="none" stroke="var(--line)" strokeDasharray="2 3" />
            {["N", "E", "S", "W"].map((c, i) => (
              <text
                key={c}
                x={S / 2 + Math.sin((i * Math.PI) / 2) * (S / 2 - 14)}
                y={S / 2 - Math.cos((i * Math.PI) / 2) * (S / 2 - 14) + 4}
                textAnchor="middle"
                style={{ fontSize: 10, fill: "var(--text-3)", fontFamily: "var(--mono)" }}
              >
                {c}
              </text>
            ))}
            {best && <line x1={S / 2} y1={S / 2} x2={pos(best).x} y2={pos(best).y} stroke="var(--aurora)" strokeWidth="1.5" strokeDasharray="4 3" />}
            {d.points.map((p) => {
              const { x, y } = pos(p);
              const c = p.cloudDark;
              const isBest = best === p;
              return (
                <g
                  key={`${p.lat},${p.lon}`}
                  style={{ cursor: "pointer" }}
                  onClick={() => onPick({ lat: p.lat, lon: p.lon, label: `near ${formatLat(p.lat)} ${formatLon(p.lon)}` })}
                >
                  <title>{`${p.isCenter ? "Here" : `${dist(p.km)} ${p.compass}`}: ${c != null ? `${c}% cloud` : "no forecast"} · needs Kp ${p.reachable ? kpThirds(p.kpNeeded) : ">9"}`}</title>
                  <circle
                    cx={x}
                    cy={y}
                    r={p.isCenter ? 15 : 13}
                    fill={c == null ? "transparent" : `rgba(160,175,200,${0.12 + (c / 100) * 0.6})`}
                    stroke={isBest ? "var(--aurora)" : p.isCenter ? "var(--accent)" : "var(--line-2)"}
                    strokeWidth={isBest || p.isCenter ? 2 : 1}
                  />
                  <text x={x} y={y + 3.5} textAnchor="middle" style={{ fontSize: 9.5, fill: "var(--text)", fontFamily: "var(--mono)" }}>
                    {c != null ? `${c}` : "–"}
                  </text>
                </g>
              );
            })}
          </svg>
          <div>
            {best ? (
              <>
                <p>
                  <strong>
                    Head ~{dist(best.km)} {best.compass}
                  </strong>{" "}
                  (around {formatLat(best.lat)} {formatLon(best.lon)}): <strong>{best.cloudDark}% cloud</strong> forecast vs {center.cloudDark}% here
                  {best.kpNeeded < center.kpNeeded - 0.2 && best.reachable
                    ? `, and it needs only Kp ${kpThirds(best.kpNeeded)} instead of ${kpThirds(center.kpNeeded)}`
                    : ""}
                  .
                </p>
                <p className="small muted" style={{ marginTop: 6 }}>
                  Aurora model there now: {LEVEL_WORD[best.level ?? ""] ?? "—"} ({Math.max(best.overhead, best.horizon)}%).
                </p>
                <p style={{ marginTop: 10 }}>
                  <button
                    className="button"
                    type="button"
                    onClick={() =>
                      onPick({ lat: best.lat, lon: best.lon, label: `${dist(best.km)} ${best.compass} (near ${formatLat(best.lat)} ${formatLon(best.lon)})` })
                    }
                  >
                    Check that spot →
                  </button>
                </p>
              </>
            ) : (
              <p>
                {center.cloudDark != null && center.cloudDark <= 30
                  ? `Skies here look clear enough: ${center.cloudDark}% cloud forecast for ${d.window}.`
                  : `No point within ~${dist(maxKm)} is forecast to be clearly better than here (${center.cloudDark ?? "?"}% cloud).`}
              </p>
            )}
            <p className="provenance" style={{ marginTop: 10 }}>
              Numbers are % cloud cover averaged over {d.window}. Tap a circle to check that spot. Drive only where it&apos;s safe; forecasts can be wrong by a
              few hours.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
