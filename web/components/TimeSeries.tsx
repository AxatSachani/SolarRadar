"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useMeasuredWidth } from "@/lib/useMeasuredWidth";

// One interactive chart for every instrument series. Gaps in the data are
// drawn as gaps (null or a jump larger than maxGapMs) — never bridged — and
// hovering/touching reads exact values with their times. Charts sharing a
// `syncKey` share one crosshair (read speed, density, Bz and coupling at the
// same minute); arrow keys move it, so values aren't hover-only.

const syncT = new Map<string, number | null>();
const syncSubs = new Map<string, Set<() => void>>();
function setSync(key: string, t: number | null) {
  syncT.set(key, t);
  syncSubs.get(key)?.forEach((f) => f());
}
function useSync(key: string | undefined) {
  return useSyncExternalStore(
    (cb) => {
      if (!key) return () => {};
      if (!syncSubs.has(key)) syncSubs.set(key, new Set());
      syncSubs.get(key)!.add(cb);
      return () => syncSubs.get(key)?.delete(cb);
    },
    () => (key ? (syncT.get(key) ?? null) : null),
    () => null,
  );
}

export type Pt = { t: number; v: number | null };
export type Series = { key: string; label: string; color: string; points: Pt[]; unit?: string; width?: number; dash?: string; fill?: boolean };

const PAD = { l: 44, r: 10, t: 12, b: 24 };

export function TimeSeries({
  series,
  height = 200,
  log = false,
  domain,
  thresholds = [],
  bands = [],
  zero = false,
  maxGapMs = 10 * 60_000,
  ariaLabel,
  format = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)),
  tLabel = (t: number) => new Date(t).toISOString().slice(11, 16),
  xRange,
  nowT,
  syncKey,
  shadeBelow,
}: {
  series: Series[];
  height?: number;
  log?: boolean;
  domain?: [number, number];
  thresholds?: { v: number; label: string; color?: string }[];
  bands?: { from: number; to: number; label: string }[];
  zero?: boolean;
  maxGapMs?: number;
  ariaLabel: string;
  format?: (v: number) => string;
  tLabel?: (t: number) => string;
  xRange?: [number, number];
  nowT?: number;
  /** Charts with the same key share one crosshair. */
  syncKey?: string;
  /** Fill between a series and `v` where the series is below it (e.g. south Bz). */
  shadeBelow?: { key: string; v: number; color: string; label?: string };
}) {
  const [boxRef, W] = useMeasuredWidth<HTMLElement>();
  // Wide panels get a little more height so the trace isn't squashed flat.
  const H = Math.round(height * Math.min(1.25, Math.max(1, W / 900)));
  const svgRef = useRef<SVGSVGElement>(null);
  const [localT, setLocalT] = useState<number | null>(null);
  const sharedT = useSync(syncKey);
  const hoverT = syncKey ? sharedT : localT;
  const setHoverT = (t: number | null) => (syncKey ? setSync(syncKey, t) : setLocalT(t));

  const all = series.flatMap((s) => s.points);
  const ts = all.map((p) => p.t);
  const t0 = xRange?.[0] ?? Math.min(...ts);
  const t1 = xRange?.[1] ?? Math.max(...ts);
  const vals = all.map((p) => p.v).filter((v): v is number => v != null && (!log || v > 0));
  let lo = domain?.[0] ?? Math.min(...vals, ...(zero ? [0] : []));
  let hi = domain?.[1] ?? Math.max(...vals, ...(zero ? [0] : []));
  if (!domain && !log) {
    const pad = (hi - lo) * 0.08 || 1;
    lo -= pad;
    hi += pad;
  }
  const tf = (v: number) => (log ? Math.log10(v) : v);
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0 || 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => {
    const f = (tf(Math.max(log ? 1e-12 : -Infinity, v)) - tf(lo)) / (tf(hi) - tf(lo) || 1);
    return H - PAD.b - Math.max(-0.02, Math.min(1.02, f)) * (H - PAD.t - PAD.b);
  };

  const paths = useMemo(
    () =>
      series.map((s) => {
        let d = "";
        let prevT: number | null = null;
        for (const p of s.points) {
          if (p.v == null || (log && p.v <= 0) || p.t < t0 || p.t > t1) {
            prevT = null;
            continue;
          }
          const gap = prevT == null || p.t - prevT > maxGapMs;
          d += `${gap ? "M" : "L"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
          prevT = p.t;
        }
        return d;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, t0, t1, lo, hi, log, H, W, maxGapMs],
  );

  // Shaded area under a threshold (gaps stay gaps).
  const shade = useMemo(() => {
    if (!shadeBelow) return "";
    const s = series.find((x) => x.key === shadeBelow.key);
    if (!s) return "";
    const base = y(shadeBelow.v);
    let d = "";
    let seg: string[] = [];
    let first: number | null = null;
    let last: number | null = null;
    let prevT: number | null = null;
    const close = () => {
      if (seg.length > 1 && first != null && last != null) d += `M${x(first).toFixed(1)} ${base.toFixed(1)}${seg.join("")}L${x(last).toFixed(1)} ${base.toFixed(1)}Z`;
      seg = [];
      first = null;
    };
    for (const p of s.points) {
      if (p.v == null || p.t < t0 || p.t > t1 || (prevT != null && p.t - prevT > maxGapMs)) {
        close();
        prevT = p.v == null ? null : p.t;
        if (p.v == null) continue;
      }
      if (first == null) first = p.t;
      last = p.t;
      seg.push(`L${x(p.t).toFixed(1)} ${y(Math.min(p.v, shadeBelow.v)).toFixed(1)}`);
      prevT = p.t;
    }
    close();
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, shadeBelow?.key, shadeBelow?.v, t0, t1, lo, hi, H, W, maxGapMs]);

  // Y ticks.
  const yticks: number[] = [];
  if (log) {
    for (let e = Math.ceil(Math.log10(lo)); e <= Math.floor(Math.log10(hi)); e++) yticks.push(10 ** e);
  } else {
    const span = hi - lo;
    const step = niceStep(span / 4);
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) yticks.push(Number(v.toFixed(6)));
  }
  // X ticks: every 1/3/6/12/24 h depending on span.
  const spanH = (t1 - t0) / 3600_000;
  const stepH = spanH <= 3 ? 0.5 : spanH <= 8 ? 1 : spanH <= 26 ? 3 : spanH <= 80 ? 12 : 24;
  const xticks: number[] = [];
  for (let t = Math.ceil(t0 / (stepH * 3600_000)) * stepH * 3600_000; t <= t1; t += stepH * 3600_000) xticks.push(t);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (t1 - t0);
    setHoverT(t >= t0 && t <= t1 ? t : null);
  };

  const readout = hoverT
    ? series.map((s) => {
        let best: Pt | null = null;
        for (const p of s.points) if (p.v != null && (!best || Math.abs(p.t - hoverT) < Math.abs(best.t - hoverT))) best = p;
        const ok = best && Math.abs(best.t - hoverT) <= maxGapMs;
        return { s, p: ok ? best : null };
      })
    : null;

  return (
    <figure style={{ margin: 0 }} ref={boxRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="chart"
        role="img"
        aria-label={ariaLabel}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHoverT(null)}
        tabIndex={0}
        onKeyDown={(e) => {
          const step = (t1 - t0) / (e.shiftKey ? 12 : 60);
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            const cur = hoverT ?? (e.key === "ArrowRight" ? t0 : t1);
            setHoverT(Math.max(t0, Math.min(t1, cur + (e.key === "ArrowRight" ? step : -step))));
          } else if (e.key === "Escape") setHoverT(null);
        }}
        onBlur={() => setHoverT(null)}
      >
        {shade && <path d={shade} fill={shadeBelow!.color} opacity={0.22} />}
        {bands.map((b) => (
          <g key={b.label}>
            <rect x={PAD.l} width={W - PAD.l - PAD.r} y={y(b.to)} height={Math.max(0, y(b.from) - y(b.to))} fill="var(--line)" opacity={0.35} />
            <text x={W - PAD.r - 4} y={y(b.to) + 11} textAnchor="end">
              {b.label}
            </text>
          </g>
        ))}
        {yticks.map((v) => (
          <g key={v}>
            <line className="gridline" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text x={PAD.l - 6} y={y(v) + 3} textAnchor="end">
              {log ? `1e${Math.round(Math.log10(v))}` : format(v)}
            </text>
          </g>
        ))}
        {xticks.map((t) => (
          <text key={t} x={x(t)} y={H - 6} textAnchor="middle">
            {tLabel(t)}
          </text>
        ))}
        {/* A threshold outside the axis range is omitted, never pinned to an edge. */}
        {thresholds.filter((th) => th.v >= lo && th.v <= hi).map((th) => (
          <g key={th.label}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(th.v)} y2={y(th.v)} stroke={th.color ?? "var(--text-3)"} strokeDasharray="4 4" />
            <text x={PAD.l + 4} y={y(th.v) - 4} style={{ fill: th.color ?? "var(--text-3)" }}>
              {th.label}
            </text>
          </g>
        ))}
        {series.map((s, i) => (
          <path
            key={s.key}
            d={paths[i]}
            fill="none"
            stroke={s.color}
            strokeWidth={s.width ?? 2}
            strokeDasharray={s.dash}
            strokeLinejoin="round"
          />
        ))}
        {nowT && nowT > t0 && nowT < t1 && <line x1={x(nowT)} x2={x(nowT)} y1={PAD.t} y2={H - PAD.b} stroke="var(--accent)" strokeOpacity="0.6" />}
        {hoverT && (
          <g>
            <line className="cross" x1={x(hoverT)} x2={x(hoverT)} y1={PAD.t} y2={H - PAD.b} />
            {readout?.map(({ s, p }) => p && p.v != null && <circle key={s.key} cx={x(p.t)} cy={y(p.v)} r={3.5} fill={s.color} />)}
          </g>
        )}
      </svg>
      <figcaption className="chart-readout" aria-live="off">
        {readout ? (
          <>
            <span>{new Date(hoverT!).toISOString().slice(5, 16).replace("T", " ")} UTC</span>
            {readout.map(({ s, p }) => (
              <span key={s.key}>
                <i style={{ display: "inline-block", width: 10, height: 2, background: s.color, verticalAlign: "middle", marginRight: 6 }} />
                {s.label} <b>{p && p.v != null ? `${log ? p.v.toExponential(1) : format(p.v)}${s.unit ? " " + s.unit : ""}` : "no data"}</b>
              </span>
            ))}
          </>
        ) : (
          <span className="legend-row">
            {series.map((s) => (
              <span key={s.key}>
                <i style={{ background: s.color }} />
                {s.label}
                {s.unit ? ` (${s.unit})` : ""}
              </span>
            ))}
            {shadeBelow?.label && (
              <span>
                <i style={{ background: shadeBelow.color, opacity: 0.5, height: 8 }} />
                {shadeBelow.label}
              </span>
            )}
            <span className="faint">· hover, touch or use ← → for values</span>
          </span>
        )}
      </figcaption>
    </figure>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}
