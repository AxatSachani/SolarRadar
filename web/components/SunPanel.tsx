"use client";

import { useRef, useState } from "react";
import type { FlareEvent, Now, RegionsResponse, XrayResponse } from "@/lib/types";
import { formatUTC, relativeTime } from "@/lib/format";
import { b0Angle, diskXY } from "@/lib/solar";
import { FlareTimeline } from "./FlareTimeline";
import { useResource } from "@/lib/useResource";
import { AsOf } from "./AsOf";
import { TimeSeries } from "./TimeSeries";
import { Icon } from "./Icon";

// Photospheric disk radius as a fraction of the 1024-px SDO "latest" frame
// (D-015): from instrument plate scales (976″ ÷ 2.4″/px AIA, ÷ 2.016″/px HMI)
// and confirmed by limb measurement on live frames 2026-11-26 (HMI 0.4702,
// AIA 304 limb ≈ 0.40). Disk centred in the frame.
const AIA = { r: 0.397, cx: 0.5, cy: 0.5 };
const DISK: Record<string, { r: number; cx: number; cy: number }> = {
  "0193": AIA,
  "0171": AIA,
  "0304": AIA,
  HMIIC: { r: 0.47, cx: 0.5, cy: 0.5 },
};

export function SunPanel({ data, regions, now }: { data: Now; regions: RegionsResponse | null; now: Date | null }) {
  const [band, setBand] = useState("0193");
  const [movie, setMovie] = useState(false);
  const [showRegions, setShowRegions] = useState(true);
  const [picked, setPicked] = useState<number | null>(null);
  const [hl, setHl] = useState<number | null>(null); // region card hovered/focused
  const lazy = useRef<HTMLDivElement>(null);
  const xray = useResource<XrayResponse>("/v1/xray?hours=24", { every: 5 * 60_000, lazyRef: lazy });
  const flares = useResource<{ status: string; items: FlareEvent[] }>("/v1/sun/flares", { every: 10 * 60_000, lazyRef: lazy });
  const sun = data.sun.find((s) => s.band === band) ?? data.sun[0];
  const disk = DISK[band] ?? DISK["0193"];

  // NOAA updates region positions through the day (checked 2026-11-26: the
  // JSON matched sunspots in the live HMI image to ~2° without rotation,
  // while rotating from 00 UTC overshot by ~12°), so positions are used as-is.
  const imgTime = sun?.time ? new Date(sun.time) : now ?? new Date();
  const b0 = b0Angle(imgTime);
  const marks =
    regions?.items
      .map((r) => {
        const p = diskXY(r.latitude, r.longitude, b0);
        return p ? { r, x: disk.cx + p.x * disk.r, y: disk.cy - p.y * disk.r } : null;
      })
      .filter((m): m is NonNullable<typeof m> => m != null) ?? [];

  const xs = xray.data?.points ?? [];
  const notable = (flares.data?.items ?? []).filter((f) => /^[CMX]/.test(f.maxClass));

  return (
    <div className="grid wide-left">
      <div className="panel">
        <div className="panel-head">
          <div className="seg" role="group" aria-label="Wavelength">
            {data.sun.map((s) => (
              <button key={s.band} type="button" aria-pressed={s.band === band} onClick={() => setBand(s.band)}>
                {s.label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="button" type="button" aria-pressed={showRegions} onClick={() => setShowRegions((v) => !v)}>
              Active regions
            </button>
            {sun?.movieUrl && (
              <button className="button" type="button" aria-pressed={movie} onClick={() => setMovie((v) => !v)}>
                <Icon name={movie ? "stop" : "play"} size={12} /> {movie ? "Still image" : `Last 48 h (${((sun.movieBytes ?? 0) / 1e6).toFixed(1)} MB)`}
              </button>
            )}
          </div>
        </div>
        <div className="sundisk" ref={lazy}>
          {sun?.url ? (
            movie && sun.movieUrl ? (
              <video
                key={sun.movieUrl}
                src={`/api${sun.movieUrl}`}
                autoPlay
                loop
                muted
                playsInline
                controls
                aria-label={`SDO ${sun.label}, last 48 hours`}
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api${sun.url}`} alt={`The Sun in ${sun.label}: ${sun.description}`} decoding="async" />
            )
          ) : (
            <p className="unavailable">Solar image unavailable right now.</p>
          )}
          {showRegions && !movie && sun?.url && (
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" role="group" aria-label="Active regions on the disk">
              {marks.map(({ r, x, y }) => (
                <g
                  key={r.number}
                  style={{ cursor: "pointer" }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Region ${r.number}: M-flare chance ${r.mFlareProbability}%`}
                  onClick={() => setPicked(picked === r.number ? null : r.number)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault(); // Space must not scroll the page
                      setPicked(picked === r.number ? null : r.number);
                    }
                  }}
                >
                  {/* Generous invisible touch target around the small marker. */}
                  <circle cx={x} cy={y} r={0.05} fill="transparent" />
                  <circle
                    cx={x}
                    cy={y}
                    r={hl === r.number || picked === r.number ? 0.03 : 0.022}
                    fill="none"
                    stroke={hl === r.number || picked === r.number ? "#5ef0a0" : r.mFlareProbability >= 20 ? "#ffb347" : "#9cd0ff"}
                    strokeWidth={hl === r.number || picked === r.number ? 0.007 : 0.003}
                  />
                  <text
                    x={x > 0.82 ? x - 0.03 : x + 0.03}
                    y={y + 0.009}
                    textAnchor={x > 0.82 ? "end" : "start"}
                    style={{ fontSize: 0.028, fill: "#e6eefc", fontFamily: "var(--mono)" }}
                  >
                    {r.number}
                  </text>
                </g>
              ))}
            </svg>
          )}
          {picked != null &&
            !movie &&
            showRegions &&
            (() => {
              const r = regions?.items.find((x) => x.number === picked);
              return r ? (
                <div className="region-pop" role="status">
                  <strong>AR {r.number}</strong> · {r.location} · {r.area} MH · {r.spotClass} · magnetic {r.magClass}
                  <br />
                  Flare odds (24 h): C {r.cFlareProbability}% · M {r.mFlareProbability}% · X {r.xFlareProbability}% · NOAA report{" "}
                  {regions?.observed}
                  {r.cFlares + r.mFlares + r.xFlares > 0 && ` · flares today: ${r.cFlares} C, ${r.mFlares} M, ${r.xFlares} X`}
                  <button type="button" className="chip-x" aria-label="Close" onClick={() => setPicked(null)}>
                    ×
                  </button>
                </div>
              ) : null;
            })()}
          <span className="badge">
            {movie ? "48 h movie" : sun?.label}
            {showRegions && !movie && regions ? ` · ${marks.length} regions` : ""}
          </span>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          {sun?.description}.
        </p>
        {sun && (
          <AsOf
            time={movie ? sun.movieTime : sun.time}
            status={sun.status}
            now={now}
            prefix={movie ? "movie through" : "image"}
            source="NASA SDO"
          />
        )}
        {showRegions && regions && (
          <p className="provenance">
            Region positions: NOAA region list for {regions.observed}, projected onto the disk with B0 = {b0.toFixed(1)}°.
            Markers are approximate (±2–3°).
          </p>
        )}
      </div>

      <div className="grid" style={{ alignContent: "start" }}>
        <div className="panel">
          <div className="panel-head">
            <h3>X-ray flux, 24 h</h3>
            <span className="chip">GOES-{xray.data?.satellite ?? data.xray.satellite ?? "–"} · now {data.xray.class ?? "—"}</span>
          </div>
          {xs.length > 1 ? (
            <TimeSeries
              height={180}
              log
              domain={[1e-9, 1e-3]}
              bands={[
                { from: 1e-8, to: 1e-7, label: "A" },
                { from: 1e-6, to: 1e-5, label: "C" },
                { from: 1e-4, to: 1e-3, label: "X" },
              ]}
              thresholds={[
                { v: 1e-5, label: "M · R1 radio blackout", color: "var(--warn)" },
                { v: 1e-4, label: "X · R3", color: "var(--aurora-high)" },
              ]}
              series={[{ key: "x", label: "0.1–0.8 nm", color: "var(--series-2)", unit: "W/m²", points: xs.map((p) => ({ t: Date.parse(p.time), v: p.flux })) }]}
              ariaLabel={`GOES X-ray flux over 24 hours, now class ${data.xray.class ?? "unknown"}`}
            />
          ) : (
            <AsOf time={null} status={xray.error ? "down" : "fresh"} now={now} />
          )}
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Flares, last 7 days</h3>
            <span className="chip">{notable.length} C-class or above</span>
          </div>
          {!flares.data ? (
            <p className="small muted">{flares.error ? "The flare list is unavailable right now." : "Loading…"}</p>
          ) : (
            <FlareTimeline flares={notable} now={now} />
          )}
        </div>
      </div>

      <div className="panel span-2" style={{ gridColumn: "1 / -1" }}>
        <div className="panel-head">
          <h3>Active regions</h3>
          {regions && <span className="chip">NOAA report {regions.observed} · {regions.items.length} numbered regions</span>}
        </div>
        {regions && regions.items.length > 0 ? (
          <div className="region-grid">
            {[...regions.items]
              .sort((a, b) => b.mFlareProbability + b.xFlareProbability * 3 - (a.mFlareProbability + a.xFlareProbability * 3))
              .map((r) => {
                const cx = /D/.test(r.magClass) ? "delta" : /G/.test(r.magClass) ? "gamma" : /B/.test(r.magClass) ? "beta" : "alpha";
                return (
                  <button
                    key={r.number}
                    type="button"
                    className={`region-card ${cx} ${picked === r.number ? "on" : ""}`}
                    onMouseEnter={() => setHl(r.number)}
                    onMouseLeave={() => setHl(null)}
                    onFocus={() => setHl(r.number)}
                    onBlur={() => setHl(null)}
                    onClick={() => setPicked(picked === r.number ? null : r.number)}
                    aria-pressed={picked === r.number}
                  >
                    <span className="rc-top">
                      <b>AR {r.number}</b>
                      <span className="mono small">{r.location}</span>
                      <span className={`rc-mag ${cx}`} title={magTitle(r.magClass)}>
                        {MAG_WORD[cx]}
                      </span>
                    </span>
                    <span className="rc-odds">
                      {(
                        [
                          ["C", r.cFlareProbability],
                          ["M", r.mFlareProbability],
                          ["X", r.xFlareProbability],
                        ] as [string, number][]
                      ).map(([k, v]) => (
                        <span key={k} className={`rc-odd k-${k.toLowerCase()}`}>
                          <span className="rc-k">{k}</span>
                          <span className="rc-bar">
                            <i style={{ width: `${Math.max(2, v)}%` }} />
                          </span>
                          <span className="mono small">{v}%</span>
                        </span>
                      ))}
                    </span>
                    <span className="small faint">
                      {r.spots} spots · area {r.area}
                      {r.spotClass ? ` · ${r.spotClass}` : ""}
                      {r.cFlares + r.mFlares + r.xFlares ? ` · ${r.cFlares + r.mFlares + r.xFlares} flares today` : ""}
                    </span>
                  </button>
                );
              })}
          </div>
        ) : (
          <p className="small muted">{regions ? "No numbered sunspot regions on the visible disk." : "Loading the region report…"}</p>
        )}
        <p className="provenance" style={{ marginTop: 8 }}>
          Area in millionths of a hemisphere. Magnetic class (Mount Wilson): α simple · β bipolar · γ mixed · δ opposite polarities
          squeezed together — δ regions produce most big flares. Probabilities: NOAA SWPC, next 24 h.
          {regions && now && ` Report ${relativeTime(regions.observed + "T00:00:00Z", now)}.`}
        </p>
      </div>
    </div>
  );
}

const MAG_WORD: Record<string, string> = { delta: "δ · highest risk", gamma: "γ · complex", beta: "β · bipolar", alpha: "α · simple" };

function magTitle(c: string) {
  if (/D/.test(c)) return "Delta: opposite polarities in one penumbra — highest flare risk";
  if (/G/.test(c)) return "Gamma: complex mixed polarities";
  if (/B/.test(c)) return "Beta: simple bipolar";
  return "Alpha: unipolar";
}
