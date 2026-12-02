"use client";

import { useState } from "react";
import type { FlareEvent } from "@/lib/types";
import { formatUTC } from "@/lib/format";
import { useMeasuredWidth } from "@/lib/useMeasuredWidth";

// Last 7 days of C/M/X flares on a time × log-flux plot (instead of a
// table). Each flare is a stem with its class printed; focus/tap shows the
// detail. A plain list stays one click away for exact values.

const LO = -6; // C1 = 1e-6 W/m²
const HI = -3.3; // ~X5
const H = 170;
const PAD = { l: 30, r: 10, t: 12, b: 22 };

export function FlareTimeline({ flares, now }: { flares: FlareEvent[]; now: Date | null }) {
  const [sel, setSel] = useState<number | null>(null);
  const [boxRef, W] = useMeasuredWidth<HTMLDivElement>();
  const end = now?.getTime() ?? Date.now();
  const start = end - 7 * 86400_000;
  const x = (t: number) => PAD.l + ((t - start) / (end - start)) * (W - PAD.l - PAD.r);
  const y = (flux: number) => {
    const l = Math.max(LO, Math.min(HI, Math.log10(Math.max(flux, 1e-9))));
    return H - PAD.b - ((l - LO) / (HI - LO)) * (H - PAD.t - PAD.b);
  };
  const tone = (c: string) => (/^X/.test(c) ? "x" : /^M/.test(c) ? "m" : "c");
  const items = flares.filter((f) => Date.parse(f.peak) >= start);
  const s = sel != null ? items[sel] : null;

  return (
    <div className="flares" ref={boxRef}>
      <svg viewBox={`0 0 ${W} ${H}`} className="flares-svg" role="group" aria-label={`${items.length} flares of class C or above in the last 7 days`}>
        {[
          [-6, "C"],
          [-5, "M"],
          [-4, "X"],
        ].map(([l, c]) => (
          <g key={c as string}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(10 ** (l as number))} y2={y(10 ** (l as number))} className={`fl-grid g-${(c as string).toLowerCase()}`} />
            <text x={PAD.l - 8} y={y(10 ** (l as number)) + 4} className="fl-axis" textAnchor="end">
              {c}
            </text>
          </g>
        ))}
        {Array.from({ length: 8 }, (_, i) => start + i * 86400_000).map((t, i) => (
          <text key={t} x={x(t)} y={H - 6} className="fl-axis" textAnchor={i === 0 ? "start" : i === 7 ? "end" : "middle"}>
            {i === 7 ? "now" : new Date(t).toUTCString().slice(5, 11)}
          </text>
        ))}
        {items.map((f, i) => {
          const px = x(Date.parse(f.peak));
          const py = y(f.maxFlux);
          const on = sel === i;
          return (
            <g
              key={f.begin}
              className={`fl-item t-${tone(f.maxClass)} ${on ? "on" : ""}`}
              tabIndex={0}
              role="button"
              aria-label={`${f.maxClass} flare, peak ${formatUTC(f.peak)}`}
              aria-pressed={on}
              onClick={() => setSel(on ? null : i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSel(on ? null : i);
                }
              }}
            >
              <line x1={px} x2={px} y1={H - PAD.b} y2={py} />
              <circle cx={px} cy={py} r={on ? 6 : 4} />
              <circle cx={px} cy={py} r={14} fill="transparent" stroke="none" />
              {(on || !/^C/.test(f.maxClass)) && (
                <text x={px} y={py - 9} textAnchor="middle">
                  {f.maxClass}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="small" role="status" style={{ minHeight: "1.5em", margin: "4px 0 0" }}>
        {s
          ? `${s.maxClass} flare · began ${formatUTC(s.begin, now ?? undefined)}, peak ${formatUTC(s.peak, now ?? undefined)}${
              s.end ? `, ${Math.round((Date.parse(s.end) - Date.parse(s.begin)) / 60000)} min` : ", ongoing"
            }`
          : items.length
            ? "Tap a flare for its time and duration. Higher = stronger (log scale)."
            : "No C-class or stronger flares in the last 7 days."}
      </p>
      {items.length > 0 && (
        <details className="fl-list">
          <summary>Show as a list</summary>
          <ul>
            {[...items].reverse().map((f) => (
              <li key={f.begin}>
                <b className={`t-${tone(f.maxClass)}`}>{f.maxClass}</b> {formatUTC(f.peak, now ?? undefined)}
                {f.end ? ` · ${Math.round((Date.parse(f.end) - Date.parse(f.begin)) / 60000)} min` : " · ongoing"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
