"use client";

import { useState } from "react";
import type { KpPoint } from "@/lib/types";
import { ResultView } from "./ResultView";
import { kpThirds } from "@/lib/format";
import { useMeasuredWidth } from "@/lib/useMeasuredWidth";

// 3-hour Kp bars from NOAA's combined observed/estimated/predicted product.
// Kind is shown by fill style AND named in the legend and per-bar labels —
// never by color alone (§2.7).

const H = 250;
const PAD = { l: 30, r: 8, t: 22, b: 30 };

// Kp level colours, matching the Kp bullet scale: quiet, active/G1 (good for
// aurora), G2, G3+. Storm bars also carry a "G" label (colour isn't the only cue).
function kpTone(kp: number) {
  return kp >= 7 ? "var(--aurora-high)" : kp >= 6 ? "var(--warn)" : kp >= 4 ? "var(--aurora)" : "var(--muted)";
}

export function KpChart({ points, now }: { points: KpPoint[]; now: Date }) {
  // Show ~3 days back and everything forecast ahead.
  const from = now.getTime() - 3 * 86400_000;
  const pts = points.filter((p) => new Date(p.time).getTime() + p.binMinutes * 60_000 > from);
  if (pts.length === 0) return null;

  return (
    <ResultView
      label="Kp index"
      columns={["Time (UTC)", "Kp", "Kind"]}
      rows={pts}
      cells={(p) => [p.time.slice(0, 16).replace("T", " "), p.kp, p.kind === "predicted" ? "forecast" : p.kind]}
    >
      <KpBars pts={pts} now={now} />
    </ResultView>
  );
}

function KpBars({ pts, now }: { pts: KpPoint[]; now: Date }) {
  const [sel, setSel] = useState<string | null>(null);
  const [boxRef, W] = useMeasuredWidth<HTMLElement>();
  const t0 = new Date(pts[0].time).getTime();
  const last = pts[pts.length - 1];
  const t1 = new Date(last.time).getTime() + last.binMinutes * 60_000;
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (kp: number) => PAD.t + (1 - kp / 9) * (H - PAD.t - PAD.b);
  const nowX = x(now.getTime());

  const days: number[] = [];
  const d = new Date(t0);
  d.setUTCHours(0, 0, 0, 0);
  for (let t = d.getTime() + 86400_000; t < t1; t += 86400_000) days.push(t);

  const label = `Kp index, 3-hour values from ${pts[0].time.slice(0, 10)} with NOAA forecast to ${last.time.slice(0, 10)}. Peak ${kpThirds(
    Math.max(...pts.map((p) => p.kp)),
  )}.`;

  return (
    <figure style={{ margin: 0 }} ref={boxRef}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={label}>
        <defs>
          <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="var(--surface)" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="var(--muted)" strokeWidth="2" />
          </pattern>
        </defs>
        {[0, 3, 5, 7, 9].map((k) => (
          <g key={k}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(k)} y2={y(k)} strokeDasharray={k === 5 ? "4 4" : undefined} />
            <text x={PAD.l - 8} y={y(k) + 4} textAnchor="end">
              {k}
            </text>
          </g>
        ))}
        <text x={W - PAD.r} y={y(5) - 5} textAnchor="end">
          G1 storm threshold
        </text>
        {days.map((t) => (
          <g key={t}>
            <line className="grid" x1={x(t)} x2={x(t)} y1={PAD.t} y2={H - PAD.b} opacity={0.5} />
            {/* Skip a label that would run past the right edge. */}
            {x(t) + 96 < W && (
              <text x={x(t) + 4} y={H - 10}>
                {new Date(t).toUTCString().slice(0, 11)}
              </text>
            )}
          </g>
        ))}
        {pts.map((p) => {
          const a = new Date(p.time).getTime();
          const bx = x(a) + 1;
          const bw = Math.max(1, x(a + p.binMinutes * 60_000) - x(a) - 2);
          const color = kpTone(p.kp);
          const fill = p.kind === "observed" ? color : p.kind === "estimated" ? color : "none";
          const g = p.kp >= 5 ? `G${Math.min(5, Math.floor(p.kp) - 4)}` : null;
          const on = sel === p.time;
          const desc = `${p.time.slice(0, 16).replace("T", " ")} UTC: Kp ${kpThirds(p.kp)} (${p.kind === "observed" ? "observed" : p.kind === "estimated" ? "NOAA estimate" : "NOAA forecast"})${g ? `, ${g} storm` : ""}`;
          return (
            <g
              key={p.time}
              className={`kpbar ${on ? "on" : ""}`}
              tabIndex={0}
              role="button"
              aria-label={desc}
              aria-pressed={on}
              onClick={() => setSel(on ? null : p.time)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSel(on ? null : p.time);
                }
              }}
            >
              <rect
                x={bx}
                y={y(p.kp)}
                width={bw}
                height={Math.max(1, y(0) - y(p.kp))}
                fill={fill}
                fillOpacity={p.kind === "estimated" ? 0.45 : 1}
                stroke={p.kind === "observed" ? "none" : color}
                strokeWidth={on ? 2.5 : p.kind === "predicted" ? 1.5 : 1}
              />
              {g && bw >= 12 && (
                <text x={bx + bw / 2} y={y(p.kp) - 4} textAnchor="middle" style={{ fill: color, fontWeight: 700 }}>
                  {g}
                </text>
              )}
              <title>{desc}</title>
            </g>
          );
        })}
        {nowX > PAD.l && nowX < W - PAD.r && (
          <g>
            <line x1={nowX} x2={nowX} y1={PAD.t - 4} y2={H - PAD.b} stroke="var(--text)" strokeWidth="1.5" />
            <text x={nowX + 4} y={PAD.t + 6} style={{ fill: "var(--text)" }}>
              now
            </text>
          </g>
        )}
      </svg>
      <p className="small" role="status" style={{ minHeight: "1.5em", margin: "4px 0 0" }}>
        {(() => {
          const p = pts.find((x) => x.time === sel);
          return p
            ? `${p.time.slice(0, 16).replace("T", " ")} UTC: Kp ${kpThirds(p.kp)} — ${p.kind === "observed" ? "observed" : p.kind === "estimated" ? "NOAA estimate" : "NOAA forecast"}${p.kp >= 5 ? ` (G${Math.min(5, Math.floor(p.kp) - 4)} storm)` : ""}`
            : "Tap a bar (or Tab to it) for its time and value.";
        })()}
      </p>
      <ul className="legend" style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: 8 }}>
        <li>
          <span className="swatch" style={{ background: "var(--muted)" }} />
          Observed
        </li>
        <li>
          <span className="swatch" style={{ background: "repeating-linear-gradient(45deg, var(--muted) 0 2px, transparent 2px 5px)" }} />
          NOAA estimate (faded)
        </li>
        <li>
          <span className="swatch" style={{ background: "transparent", border: "1.5px solid var(--muted)" }} />
          NOAA forecast
        </li>
        <li>
          <span className="swatch" style={{ background: "var(--aurora)" }} />
          Kp 4–5 active · G1
        </li>
        <li>
          <span className="swatch" style={{ background: "var(--warn)" }} />
          G2
        </li>
        <li>
          <span className="swatch" style={{ background: "var(--aurora-high)" }} />
          G3+
        </li>
      </ul>
    </figure>
  );
}
