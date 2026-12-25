"use client";

import { useRef, useState, type ComponentProps } from "react";
import type { DstPoint, FeedStatus, HemiPowerPoint, KpResponse, SolarWindResponse, WindRow } from "@/lib/types";
import { useResource } from "@/lib/useResource";
import { AsOf } from "./AsOf";
import { Incoming } from "./Incoming";
import { KpChart } from "./KpChart";
import { ResultView } from "./ResultView";
import { TimeSeries, type Series } from "./TimeSeries";

type WindSeries = Omit<Series, "points" | "unit"> & { unit: string; field: Exclude<keyof WindRow, "time"> };

// One field selection drives both views, in the same UTC order as the CSV.
function WindChart({ rows, series, ...chart }: Omit<ComponentProps<typeof TimeSeries>, "series"> & { rows: WindRow[]; series: WindSeries[] }) {
  return (
    <ResultView
      label={chart.ariaLabel}
      columns={["Time (UTC)", ...series.map((s) => s.label + " (" + s.unit + ")")]}
      rows={rows}
      cells={(row) => [row.time.slice(0, 16).replace("T", " "), ...series.map((s) => row[s.field] ?? null)]}
    >
      <TimeSeries
        {...chart}
        series={series.map(({ field, ...s }) => ({ ...s, points: rows.map((row) => ({ t: Date.parse(row.time), v: row[field] ?? null })) }))}
      />
    </ResultView>
  );
}

type Proton = { time: string; p10: number | null; p100: number | null };

export function FieldPanel({ kp, now }: { kp: KpResponse | null; now: Date | null }) {
  const lazy = useRef<HTMLDivElement>(null);
  const [hours, setHours] = useState(6);
  const wind = useResource<SolarWindResponse>(`/v1/solarwind?hours=${hours}`, { every: 2 * 60_000, lazyRef: lazy });
  const dst = useResource<{ status: FeedStatus; points: DstPoint[] }>("/v1/space/dst", { every: 30 * 60_000, lazyRef: lazy });
  const hpi = useResource<{ status: FeedStatus; points: HemiPowerPoint[] }>("/v1/space/hemipower", { every: 5 * 60_000, lazyRef: lazy });
  const pro = useResource<{ status: FeedStatus; points: Proton[] }>("/v1/space/protons", { every: 5 * 60_000, lazyRef: lazy });

  const rows = wind.data?.points ?? [];
  const nowT = now?.getTime();
  const tl = (t: number) => new Date(t).toISOString().slice(11, 16);
  const dl = (t: number) => new Date(t).toUTCString().slice(5, 11);

  return (
    <div className="grid" ref={lazy}>
      <Incoming rows={rows} now={now} />
      <div className="panel">
        <div className="panel-head">
          <h3>Solar wind at L1</h3>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className="chip">{wind.data?.spacecraft?.join(", ") ?? "—"} · active spacecraft only</span>
            {rows.length > 0 && (
              <button
                className="button ghost"
                type="button"
                onClick={() => {
                  // CSV of exactly the rows shown (empty cells = no measurement).
                  const head = "time_utc,speed_km_s,density_cm3,bt_nT,by_gsm_nT,bz_gsm_nT,newell_coupling_k\n";
                  const f = (v: number | null | undefined) => (v == null ? "" : String(v));
                  const body = rows.map((r) => [r.time, f(r.speed), f(r.density), f(r.bt), f(r.byGsm), f(r.bzGsm), f(r.coupling)].join(",")).join("\n");
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(new Blob([head + body + "\n"], { type: "text/csv" }));
                  a.download = `solarradar-solar-wind-${hours}h-${new Date().toISOString().slice(0, 16).replace(":", "")}Z.csv`;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                }}
              >
                ⤓ CSV
              </button>
            )}
            <div className="seg" role="group" aria-label="Time span">
              {[2, 6, 24].map((h) => (
                <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)}>
                  {h} h
                </button>
              ))}
            </div>
          </div>
        </div>
        {rows.length > 1 ? (
          <div className="grid two">
            <WindChart
              rows={rows}
              height={170}
              ariaLabel="Solar wind speed"
              syncKey="sw"
              thresholds={[{ v: 500, label: "fast" }]}
              series={[{ key: "v", label: "Speed", unit: "km/s", color: "var(--series-1)", field: "speed" }]}
              tLabel={tl}
              nowT={nowT}
            />
            <WindChart
              rows={rows}
              height={170}
              ariaLabel="Solar wind density"
              syncKey="sw"
              zero
              series={[{ key: "n", label: "Density", unit: "p/cm³", color: "var(--series-2)", field: "density" }]}
              tLabel={tl}
            />
            <WindChart
              rows={rows}
              height={170}
              ariaLabel="Interplanetary magnetic field components"
              syncKey="sw"
              shadeBelow={{ key: "bz", v: 0, color: "var(--aurora)", label: "shaded: Bz south (drives aurora)" }}
              zero
              thresholds={[{ v: 0, label: "Bz < 0: south — drives aurora", color: "var(--aurora)" }]}
              series={[
                { key: "bt", label: "Bt", unit: "nT", color: "var(--text-3)", width: 1.2, field: "bt" },
                { key: "by", label: "By", unit: "nT", color: "var(--series-3)", width: 1.2, field: "byGsm" },
                { key: "bz", label: "Bz", unit: "nT", color: "var(--series-4)", width: 2, field: "bzGsm" },
              ]}
              format={(v) => v.toFixed(0)}
              tLabel={tl}
            />
            <WindChart
              rows={rows}
              height={170}
              ariaLabel="Newell coupling"
              syncKey="sw"
              zero
              series={[{ key: "c", label: "Coupling", unit: "kNewell", color: "var(--series-3)", field: "coupling" }]}
              tLabel={tl}
            />
          </div>
        ) : (
          <AsOf time={null} status={wind.error ? "down" : "fresh"} now={now} />
        )}
        <p className="provenance" style={{ marginTop: 6 }}>
          NOAA real-time solar wind, 1-minute data from the spacecraft NOAA marks active. Coupling: Newell et al. (2007), computed by SolarRadar from each
          minute&apos;s measured speed, By and Bz.
        </p>
      </div>

      <div className="grid two">
        <div className="panel">
          <div className="panel-head">
            <h3>Kp index: past 3 days and NOAA forecast</h3>
          </div>
          {kp && kp.forecast.points.length > 0 && now ? (
            <KpChart points={kp.forecast.points} now={now} />
          ) : (
            <AsOf time={null} status={kp?.forecast.status ?? "down"} now={now} />
          )}
        </div>
        <div className="panel">
          <div className="panel-head">
            <h3>Dst · storm strength, 7 days</h3>
          </div>
          {dst.data && dst.data.points.length > 1 ? (
            <TimeSeries
              height={210}
              ariaLabel="Dst index over 7 days"
              zero
              maxGapMs={3 * 3600_000}
              thresholds={[
                { v: -50, label: "moderate storm", color: "var(--warn)" },
                { v: -100, label: "intense storm", color: "var(--aurora-high)" },
              ]}
              series={[
                { key: "dst", label: "Dst", unit: "nT", color: "var(--series-1)", points: dst.data.points.map((p) => ({ t: Date.parse(p.time), v: p.dst })) },
              ]}
              format={(v) => v.toFixed(0)}
              tLabel={dl}
            />
          ) : (
            <AsOf time={null} status={dst.error ? "down" : "fresh"} now={now} />
          )}
          <p className="provenance">Kyoto WDC quick-look Dst via NOAA. More negative = stronger ring current = bigger storm.</p>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h3>Auroral power, today</h3>
          </div>
          {hpi.data && hpi.data.points.length > 1 ? (
            <TimeSeries
              height={190}
              ariaLabel="Hemispheric auroral power today"
              zero
              series={[
                {
                  key: "n",
                  label: "North",
                  unit: "GW",
                  color: "var(--aurora)",
                  points: hpi.data.points.map((p) => ({ t: Date.parse(p.observation), v: p.north })),
                },
                {
                  key: "s",
                  label: "South",
                  unit: "GW",
                  color: "var(--series-3)",
                  dash: "4 3",
                  points: hpi.data.points.map((p) => ({ t: Date.parse(p.observation), v: p.south })),
                },
              ]}
              format={(v) => v.toFixed(0)}
              tLabel={tl}
            />
          ) : (
            <AsOf time={null} status={hpi.error ? "down" : "fresh"} now={now} />
          )}
          <p className="provenance">NOAA OVATION Prime hemispheric power (modeled). ~20 GW quiet, 50+ GW active, 100+ GW storm.</p>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h3>Energetic protons, 24 h</h3>
          </div>
          {pro.data && pro.data.points.length > 1 ? (
            <TimeSeries
              height={190}
              log
              domain={[1e-2, 1e5]}
              ariaLabel="GOES proton flux over 24 hours"
              thresholds={[{ v: 10, label: "S1 radiation storm (≥10 MeV)", color: "var(--warn)" }]}
              series={[
                {
                  key: "p10",
                  label: "≥10 MeV",
                  unit: "pfu",
                  color: "var(--series-2)",
                  points: pro.data.points.map((p) => ({ t: Date.parse(p.time), v: p.p10 })),
                },
                {
                  key: "p100",
                  label: "≥100 MeV",
                  unit: "pfu",
                  color: "var(--series-3)",
                  points: pro.data.points.map((p) => ({ t: Date.parse(p.time), v: p.p100 })),
                },
              ]}
              tLabel={tl}
            />
          ) : (
            <AsOf time={null} status={pro.error ? "down" : "fresh"} now={now} />
          )}
          <p className="provenance">GOES integral proton flux. Radiation storms matter for polar flights and satellites, not aurora.</p>
        </div>
      </div>
    </div>
  );
}
