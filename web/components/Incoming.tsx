"use client";

import { fmtDuration, formatUTC } from "@/lib/format";
import { inTransit, propagate, type Row } from "@/lib/propagate";
import { TimeSeries } from "./TimeSeries";

// "Already on its way": the solar wind measured at L1 in the last hour, placed
// at the time it should reach Earth. It's the only true short-term forecast of
// conditions at Earth — the data already exists, it just hasn't arrived yet.

export function Incoming({ rows, now }: { rows: Row[]; now: Date | null }) {
  if (!now || rows.length < 10) return null;
  const t = now.getTime();
  const arr = propagate(rows).filter((a) => a.arrives > t - 45 * 60_000);
  if (arr.length < 5) return null;
  const s = inTransit(arr, t);
  const end = Math.max(t + 5 * 60_000, ...arr.map((a) => a.arrives));

  const sentence =
    s.count === 0
      ? "Nothing measured at L1 is still in transit (the latest data may be delayed)."
      : s.firstSouth
        ? `A southward field (Bz ${s.firstSouth.bz!.toFixed(1)} nT) reaches Earth ≈ ${formatUTC(new Date(s.firstSouth.arrives).toISOString(), now)} (in ${fmtDuration((s.firstSouth.arrives - t) / 60_000)}) — watch for brightening about then.`
        : s.minBz != null && s.minBz < 0
          ? `The next ${s.horizonMin} min at Earth: Bz dips to ${s.minBz.toFixed(1)} nT at most — weakly southward at times.`
          : `The next ${s.horizonMin} min at Earth: Bz stays northward (lowest ${s.minBz?.toFixed(1) ?? "—"} nT). No boost on the way.`;

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Already on its way to Earth</h3>
        <span className="chip">≈ {s.horizonMin} min of solar wind in transit</span>
      </div>
      <p style={{ marginBottom: 8 }}>{sentence}</p>
      <TimeSeries
        height={150}
        zero
        xRange={[t - 45 * 60_000, end]}
        nowT={t}
        maxGapMs={4 * 60_000}
        thresholds={[{ v: -5, label: "−5 nT: sustained south drives aurora", color: "var(--aurora)" }]}
        series={[
          { key: "bz", label: "Bz at Earth arrival", unit: "nT", color: "var(--series-4)", width: 2, points: arr.map((a) => ({ t: a.arrives, v: a.bz })) },
        ]}
        format={(v) => v.toFixed(0)}
        ariaLabel="Bz measured at L1, plotted at its estimated arrival time at Earth"
      />
      <p className="provenance">
        Each minute measured at L1 is shifted by 1.5 million km ÷ its own measured speed. Right of the blue line has not reached Earth yet. Timing is
        approximate (± a few minutes).
      </p>
    </div>
  );
}
