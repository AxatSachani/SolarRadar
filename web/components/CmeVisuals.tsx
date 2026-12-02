"use client";

import { useState } from "react";
import type { CME } from "@/lib/types";
import { formatUTC } from "@/lib/format";
import { useMeasuredWidth } from "@/lib/useMeasuredWidth";

// CME visuals (instead of a table). All positions come from DONKI/Enlil
// times and speeds; the ±10 h band is the model's typical arrival error.

/** Launch → modeled arrival, with the ±10 h window and "now". */
export function ArrivalWindow({ c, now }: { c: CME; now: Date | null }) {
  const L = Date.parse(c.start);
  const A = Date.parse(c.earthArrival!);
  const E = A + 16 * 3600_000;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - L) / (E - L)) * 100));
  const n = now?.getTime() ?? null;
  const inWindow = n != null && n >= A - 10 * 3600_000 && n <= A + 10 * 3600_000;
  return (
    <div
      className="arrwin"
      role="img"
      aria-label={`Timeline: launched ${formatUTC(c.start)}, modeled arrival ${formatUTC(c.earthArrival!)} plus or minus 10 hours${inWindow ? "; now inside the arrival window" : ""}.`}
    >
      <div className="arrwin-track">
        <span className="arrwin-band" style={{ left: `${pct(A - 10 * 3600_000)}%`, width: `${pct(A + 10 * 3600_000) - pct(A - 10 * 3600_000)}%` }} />
        {n != null && <span className="arrwin-done" style={{ width: `${pct(n)}%` }} />}
        <span className="arrwin-tick launch" style={{ left: "0%" }} />
        <span className="arrwin-tick arrive" style={{ left: `${pct(A)}%` }} />
        {n != null && <span className="arrwin-now" style={{ left: `${pct(n)}%` }} />}
      </div>
      <div className="arrwin-labels">
        <span style={{ left: "0%" }}>
          Launched
          <br />
          {formatUTC(c.start, now ?? undefined)}
        </span>
        <span style={{ left: `${pct(A)}%` }} className="mid">
          Modeled arrival ±10 h
          <br />
          {formatUTC(c.earthArrival!, now ?? undefined)}
        </span>
        {n != null && (
          <span style={{ left: `${pct(n)}%` }} className={`mid now ${pct(n) > 85 ? "end" : ""}`}>
            now
          </span>
        )}
      </div>
    </div>
  );
}

const H = 220;
const PAD = { l: 44, r: 12, t: 14, b: 26 };

/** Last 7 days of CMEs: launch time × speed, size = width, colour + label = Earth impact. */
export function CmeChart({ items, now }: { items: CME[]; now: Date | null }) {
  const [sel, setSel] = useState<string | null>(null);
  const [boxRef, W] = useMeasuredWidth<HTMLDivElement>();
  const end = now?.getTime() ?? Date.now();
  const start = end - 7 * 86400_000;
  const vmax = Math.max(1500, ...items.map((c) => c.speed ?? 0)) * 1.08;
  const x = (t: number) => PAD.l + ((t - start) / (end - start)) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - (v / vmax) * (H - PAD.t - PAD.b);
  const kind = (c: CME) => (c.earthArrival ? (c.earthGlancing ? "glance" : "earth") : "miss");
  const s = items.find((c) => c.id === sel) ?? null;
  return (
    <div className="cmechart" ref={boxRef}>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${items.length} CMEs in the last 7 days by launch time and speed`}>
        {[500, 1000].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="cc-guide" />
            <text x={PAD.l + 4} y={y(v) - 4} textAnchor="start" className="cc-axis">
              {v === 500 ? "fast ≥ 500 km/s" : "very fast ≥ 1000 km/s"}
            </text>
          </g>
        ))}
        <text x={PAD.l - 6} y={y(0)} textAnchor="end" className="cc-axis">
          0
        </text>
        <text x={PAD.l - 6} y={y(1000) + 4} textAnchor="end" className="cc-axis">
          1000
        </text>
        {Array.from({ length: 8 }, (_, i) => start + i * 86400_000).map((t, i) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor={i === 0 ? "start" : i === 7 ? "end" : "middle"} className="cc-axis">
            {i === 7 ? "now" : new Date(t).toUTCString().slice(5, 11)}
          </text>
        ))}
        {items
          .filter((c) => c.speed != null && Date.parse(c.start) >= start)
          .map((c) => {
            const cx = x(Date.parse(c.start));
            const cy = y(c.speed!);
            const r = Math.min(14, 4 + (c.halfAngle ?? 15) / 8);
            const on = sel === c.id;
            return (
              <g
                key={c.id}
                className={`cc-dot k-${kind(c)} ${on ? "on" : ""}`}
                tabIndex={0}
                role="button"
                aria-pressed={on}
                aria-label={`CME ${formatUTC(c.start)}, ${Math.round(c.speed!)} km/s${c.earthArrival ? `, modeled to reach Earth ${formatUTC(c.earthArrival)}` : ", no Earth arrival modeled"}`}
                onClick={() => setSel(on ? null : c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSel(on ? null : c.id);
                  }
                }}
              >
                <circle cx={cx} cy={cy} r={r} />
                <circle cx={cx} cy={cy} r={Math.max(r, 12)} fill="transparent" stroke="none" />
                {c.earthArrival && (
                  <text x={cx} y={cy - r - 4} textAnchor="middle">
                    Earth{c.earthGlancing ? " (glancing)" : ""}
                  </text>
                )}
              </g>
            );
          })}
      </svg>
      <p className="small" role="status" style={{ minHeight: "1.5em", margin: "4px 0 0" }}>
        {s ? (
          <>
            Launched {formatUTC(s.start, now ?? undefined)}
            {s.source ? ` from ${s.source}` : ""} · {Math.round(s.speed ?? 0)} km/s · {s.halfAngle != null ? `${Math.round(s.halfAngle * 2)}° wide` : "width —"}{" "}
            ·{" "}
            {s.earthArrival
              ? `Earth ${formatUTC(s.earthArrival, now ?? undefined)}${s.earthGlancing ? " (glancing)" : ""}`
              : s.impacts.length
                ? `reaches ${s.impacts.map((i) => i.location).join(", ")}`
                : "no arrival modeled"}{" "}
            ·{" "}
            <a href={s.link} target="_blank" rel="noreferrer">
              DONKI record
            </a>
          </>
        ) : (
          "Tap a CME for details. Bigger dot = wider cloud; green = modeled to reach Earth, amber = glancing."
        )}
      </p>
      <details className="fl-list">
        <summary>Show as a list</summary>
        <ul>
          {items.map((c) => (
            <li key={c.id}>
              <a href={c.link} target="_blank" rel="noreferrer">
                {formatUTC(c.start, now ?? undefined)}
              </a>{" "}
              · {c.speed != null ? `${Math.round(c.speed)} km/s` : "—"} ·{" "}
              {c.earthArrival ? `Earth ${formatUTC(c.earthArrival, now ?? undefined)}` : "no Earth arrival"}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
