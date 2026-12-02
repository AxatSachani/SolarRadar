"use client";

import { useRef } from "react";
import { formatUTC, kpThirds } from "@/lib/format";
import { useResource } from "@/lib/useResource";
import { TimeSeries } from "./TimeSeries";

// How good is NOAA's Kp forecast? SolarRadar records what NOAA predicted
// ~24 h and ~3 h before each 3-hour bin and compares with the observed Kp
// (D-020). NOAA's own product overwrites past predictions, so this record
// exists only because we keep it.

type Bin = { start: string; predicted24: number | null; predicted3: number | null; observed: number | null };
type Stats = { n: number; mae: number | null; bias: number | null; within1: number | null; storms: number; hits: number; falseAlarms: number };
type R = { tracking: boolean; since?: string; days?: number; bins: Bin[]; lead24?: Stats; lead3?: Stats };

function StatLine({ label, s }: { label: string; s?: Stats }) {
  if (!s || s.n === 0) return null;
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="v">
        ±{s.mae!.toFixed(2)} <small>Kp avg. error</small>
      </span>
      <span className="m">
        {Math.round(s.within1! * 100)}% within 1 Kp ·{" "}
        {s.bias! > 0.05 ? `over-forecasts by ${s.bias!.toFixed(2)}` : s.bias! < -0.05 ? `under-forecasts by ${(-s.bias!).toFixed(2)}` : "no bias"} · {s.n} bins
        {s.storms > 0 || s.falseAlarms > 0 ? ` · storms caught ${s.hits}/${s.storms}, false alarms ${s.falseAlarms}` : ""}
      </span>
    </div>
  );
}

export function ForecastSkill({ now }: { now: Date | null }) {
  const lazy = useRef<HTMLDivElement>(null);
  const r = useResource<R>("/v1/kp/verification?days=14", { every: 30 * 60_000, lazyRef: lazy });
  const d = r.data;
  const pts = (f: (b: Bin) => number | null) => (d?.bins ?? []).map((b) => ({ t: Date.parse(b.start) + 90 * 60_000, v: f(b) }));
  const verified = d?.lead24?.n ?? 0;

  return (
    <div className="panel" ref={lazy}>
      <div className="panel-head">
        <h3>How good is NOAA&apos;s Kp forecast?</h3>
        {d?.since && <span className="chip">tracked by SolarRadar since {formatUTC(d.since, now ?? undefined)}</span>}
      </div>
      {!d ? (
        <p className="small muted">{r.error ? "Unavailable right now." : "Loading…"}</p>
      ) : !d.tracking ? (
        <p className="small muted">Forecast tracking is not running on this server.</p>
      ) : (
        <>
          {verified > 0 ? (
            <div className="stats" style={{ marginBottom: 12 }}>
              <StatLine label="Forecast made 24 h ahead" s={d.lead24} />
              <StatLine label="Forecast made 3 h ahead" s={d.lead3} />
            </div>
          ) : (
            <p className="small muted" style={{ marginBottom: 10 }}>
              Collecting. NOAA overwrites past predictions, so we record them ourselves: the first comparisons appear once NOAA has observed the bins we saw
              forecast a day ahead (about 24–30 hours after tracking starts).
            </p>
          )}
          {d.bins.length > 1 && (
            <TimeSeries
              height={180}
              domain={[0, 9]}
              maxGapMs={4 * 3600_000}
              thresholds={[{ v: 5, label: "G1", color: "var(--aurora-high)" }]}
              series={[
                { key: "o", label: "Observed", color: "var(--text)", width: 2.5, points: pts((b) => b.observed) },
                { key: "p24", label: "Predicted 24 h ahead", color: "var(--series-2)", dash: "5 4", points: pts((b) => b.predicted24) },
                { key: "p3", label: "Predicted 3 h ahead", color: "var(--series-1)", dash: "2 3", points: pts((b) => b.predicted3) },
              ]}
              format={(v) => kpThirds(v)}
              tLabel={(t) => new Date(t).toUTCString().slice(5, 11)}
              ariaLabel="Observed Kp versus NOAA's earlier predictions"
            />
          )}
          <p className="provenance" style={{ marginTop: 6 }}>
            Predictions are NOAA SWPC&apos;s 3-hour Kp forecast as we saw it 21–27 h and 0–6 h before each bin; observed is NOAA&apos;s planetary Kp. Storm = Kp
            ≥ 5.
          </p>
        </>
      )}
    </div>
  );
}
