import type { WindRow } from "@/lib/types";

// Two stacked line charts sharing a time axis: solar wind speed and Bz.
// Null values break the line — a gap is shown as a gap, never bridged.

const W = 720;
const ROW = 170;
const PAD = { l: 48, r: 8, t: 24, b: 26 };

type Key = "speed" | "bzGsm";

function segments(rows: WindRow[], key: Key, x: (t: number) => number, y: (v: number) => number): string[] {
  const out: string[] = [];
  let cur = "";
  let lastT = 0;
  for (const r of rows) {
    const v = r[key];
    const t = new Date(r.time).getTime();
    // Break on nulls and on missing minutes longer than 5 min.
    if (v == null || (cur && t - lastT > 5 * 60_000)) {
      if (cur) out.push(cur);
      cur = "";
      if (v == null) continue;
    }
    cur += `${cur ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`;
    lastT = t;
  }
  if (cur) out.push(cur);
  return out;
}

function Panel({
  rows,
  keyName,
  title,
  unit,
  domain,
  zeroLine,
  t0,
  t1,
}: {
  rows: WindRow[];
  keyName: Key;
  title: string;
  unit: string;
  domain: [number, number];
  zeroLine?: boolean;
  t0: number;
  t1: number;
}) {
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - domain[0]) / (domain[1] - domain[0])) * (ROW - PAD.t - PAD.b);
  const ticks = [domain[0], (domain[0] + domain[1]) / 2, domain[1]];
  const hours: number[] = [];
  for (let t = Math.ceil(t0 / 3600_000) * 3600_000; t <= t1; t += 3600_000) hours.push(t);
  const vals = rows.map((r) => r[keyName]).filter((v): v is number => v != null);
  const latest = vals.at(-1);
  return (
    <svg
      viewBox={`0 0 ${W} ${ROW}`}
      className="chart"
      role="img"
      aria-label={`${title} over the last ${Math.round((t1 - t0) / 3600_000)} hours${latest != null ? `, latest ${latest} ${unit}` : ""}`}
    >
      {ticks.map((v) => (
        <g key={v}>
          <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
          <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end">
            {Math.round(v)}
          </text>
        </g>
      ))}
      {zeroLine && <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeDasharray="3 3" />}
      {hours.map((t) => (
        <text key={t} x={x(t)} y={ROW - 6} textAnchor="middle">
          {String(new Date(t).getUTCHours()).padStart(2, "0")}:00
        </text>
      ))}
      <text x={PAD.l} y={PAD.t - 8} style={{ fill: "var(--text)" }}>
        {title} ({unit})
      </text>
      {segments(rows, keyName, x, y).map((d, i) => (
        <path key={i} d={d} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

export function WindChart({ rows }: { rows: WindRow[] }) {
  if (rows.length < 2) return null;
  const t0 = new Date(rows[0].time).getTime();
  const t1 = new Date(rows[rows.length - 1].time).getTime();
  const speeds = rows.map((r) => r.speed).filter((v): v is number => v != null);
  const bzs = rows.map((r) => r.bzGsm).filter((v): v is number => v != null);
  const sMax = Math.max(500, Math.ceil((Math.max(...speeds, 0) + 50) / 100) * 100);
  const sMin = Math.min(200, Math.floor((Math.min(...speeds, 9999) - 50) / 100) * 100);
  const bAbs = Math.max(10, Math.ceil(Math.max(...bzs.map(Math.abs), 0) / 5) * 5);
  return (
    <div>
      <Panel rows={rows} keyName="speed" title="Speed" unit="km/s" domain={[sMin, sMax]} t0={t0} t1={t1} />
      <Panel rows={rows} keyName="bzGsm" title="Bz" unit="nT, negative = south" domain={[-bAbs, bAbs]} zeroLine t0={t0} t1={t1} />
    </div>
  );
}
