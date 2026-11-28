"use client";

import { useEffect, useRef, useState } from "react";
import type { CME, EnlilResponse, FeedStatus } from "@/lib/types";
import { fmtDuration, formatUTC, kpThirds } from "@/lib/format";
import { useResource } from "@/lib/useResource";
import { StatusChip } from "./ui";
import { Icon } from "./Icon";

// Coronal mass ejections from NASA DONKI. Arrival times are WSA-Enlil MODEL
// output (newest run per CME) and are always labeled as such; the typical
// error of such predictions is about ±10 hours.

export function CmeTracker({ now }: { now: Date | null }) {
  const lazy = useRef<HTMLDivElement>(null);
  const cmes = useResource<{ status: FeedStatus; dataTime: string | null; items: CME[] }>("/v1/space/cmes", {
    every: 15 * 60_000,
    lazyRef: lazy,
  });
  const t = now?.getTime() ?? 0;
  const items = cmes.data?.items ?? [];
  const incoming = items
    .filter((c) => c.earthArrival && Date.parse(c.earthArrival) > t - 12 * 3600_000)
    .sort((a, b) => Date.parse(a.earthArrival!) - Date.parse(b.earthArrival!));

  return (
    <div ref={lazy}>
      {incoming.map((c) => (
        <IncomingCard key={c.id} c={c} now={now} />
      ))}
      {cmes.data && incoming.length === 0 && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <p>
            <strong>No CME is currently modeled to hit Earth.</strong>{" "}
            <span className="muted">
              {items.length} CME{items.length === 1 ? "" : "s"} left the Sun in the past 7 days; none has a WSA-Enlil Earth arrival.
            </span>
          </p>
        </div>
      )}
      <div className="grid wide-left">
        <div className="panel">
          <div className="panel-head">
            <h3>CMEs in the last 7 days</h3>
            {cmes.data && <StatusChip status={cmes.data.status} />}
          </div>
          {items.length > 0 ? (
            <div className="table-scroll" style={{ maxHeight: 420, overflowY: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Launched (UTC)</th>
                    <th className="num">Speed</th>
                    <th className="num">Width</th>
                    <th>Modeled arrivals</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => (
                    <tr key={c.id}>
                      <td className="mono">
                        <a href={c.link} target="_blank" rel="noreferrer">
                          {formatUTC(c.start, now ?? undefined)}
                        </a>
                        {c.source && <div className="faint small">from {c.source}</div>}
                      </td>
                      <td className="num">{c.speed != null ? `${Math.round(c.speed)} km/s` : "—"}</td>
                      <td className="num">{c.halfAngle != null ? `${Math.round(c.halfAngle * 2)}°` : "—"}</td>
                      <td className="small">
                        {c.earthArrival && (
                          <div style={{ color: "var(--aurora)" }}>
                            Earth {formatUTC(c.earthArrival, now ?? undefined)}
                            {c.earthGlancing ? " (glancing)" : ""}
                          </div>
                        )}
                        {c.impacts.length > 0
                          ? c.impacts.map((i) => `${i.location}${i.glancing ? " (glancing)" : ""}`).join(" · ")
                          : !c.earthArrival && <span className="faint">none modeled</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small muted">{cmes.error ? "CME data unavailable right now." : cmes.data ? "No CMEs in the last 7 days." : "Loading…"}</p>
          )}
          <p className="provenance" style={{ marginTop: 8 }}>
            NASA CCMC DONKI. Speed and width from the analysis DONKI marks most accurate; arrivals from the newest WSA-Enlil run.
          </p>
        </div>
        <EnlilPlayer />
      </div>
    </div>
  );
}

function IncomingCard({ c, now }: { c: CME; now: Date | null }) {
  const arr = Date.parse(c.earthArrival!);
  const mins = now ? (arr - now.getTime()) / 60_000 : null;
  const kpr = c.kpRange && c.kpRange.length ? `Kp ${kpThirds(Math.min(...c.kpRange))}–${kpThirds(Math.max(...c.kpRange))}` : null;
  return (
    <div className="cme-alert" role="note">
      <span className="label" style={{ color: "var(--aurora-high)" }}>
        Earth-directed CME · WSA-Enlil model
      </span>
      <div className="countdown">
        {mins == null
          ? "—"
          : mins <= 0
            ? "Arrival window now"
            : mins >= 1440
              ? `Arrives in ${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h`
              : `Arrives in ${fmtDuration(mins)}`}
      </div>
      <p>
        Modeled shock arrival <strong>{formatUTC(c.earthArrival!, now ?? undefined)}</strong> (typical error ±10 h)
        {c.earthGlancing ? ", as a glancing blow" : ""}.{kpr && ` The model run estimates ${kpr} at impact.`} Launched{" "}
        {formatUTC(c.start, now ?? undefined)}
        {c.speed != null ? ` at ${Math.round(c.speed)} km/s` : ""}.
      </p>
      <p className="provenance">
        A modeled CME arrival is not a storm guarantee: what matters is whether its magnetic field points south when it arrives.
        Watch Bz in the solar wind panel once it reaches L1.{" "}
        <a href={c.link} target="_blank" rel="noreferrer">
          DONKI record
        </a>
      </p>
    </div>
  );
}

function EnlilPlayer() {
  const lazy = useRef<HTMLDivElement>(null);
  const en = useResource<EnlilResponse>("/v1/space/enlil?step=3", { every: 60 * 60_000, lazyRef: lazy });
  const frames = en.data?.frames ?? [];
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState<Set<number>>(new Set());

  // Start at the frame nearest "now" once the list arrives.
  useEffect(() => {
    if (!frames.length) return;
    const t = Date.now();
    let best = 0;
    frames.forEach((f, k) => {
      if (Math.abs(Date.parse(f.time) - t) < Math.abs(Date.parse(frames[best].time) - t)) best = k;
    });
    setI(best);
  }, [frames.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preload only while playing (saves data on mobile).
  useEffect(() => {
    if (!playing || !frames.length) return;
    frames.forEach((f, k) => {
      if (loaded.has(k)) return;
      const im = new Image();
      im.onload = () => setLoaded((s) => new Set(s).add(k));
      im.src = `/api${f.url}`;
    });
  }, [playing, frames]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing || !frames.length) return;
    const id = setInterval(() => setI((k) => (k + 1) % frames.length), 220);
    return () => clearInterval(id);
  }, [playing, frames.length]);

  const f = frames[i];
  const isFuture = f ? Date.parse(f.time) > Date.now() : false;
  return (
    <div className="panel" ref={lazy}>
      <div className="panel-head">
        <h3>WSA-Enlil solar wind model</h3>
        {f && <span className={`chip ${isFuture ? "warn" : ""}`}>{isFuture ? "forecast" : "past"} · {formatUTC(f.time)}</span>}
      </div>
      {f ? (
        <>
          <div className="enlil">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api${f.url}`} alt={`NOAA WSA-Enlil model frame for ${f.time}`} />
          </div>
          <div className="player">
            <button className="button" type="button" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
              <Icon name={playing ? "pause" : "play"} size={12} /> {playing ? "Pause" : "Play"}
            </button>
            <input
              type="range"
              min={0}
              max={frames.length - 1}
              value={i}
              onChange={(e) => {
                setPlaying(false);
                setI(Number(e.target.value));
              }}
              aria-label="Model time"
            />
            <span className="mono small faint">
              {i + 1}/{frames.length}
            </span>
          </div>
          <p className="provenance" style={{ marginTop: 8 }}>
            NOAA SWPC run of the WSA-Enlil model. Top row: solar wind density; bottom row: speed. Left: the ecliptic seen from
            above (Sun at the centre, Earth on the right); middle: edge-on; right: the model&apos;s values at Earth and STEREO-A,
            with the frame time marked. A CME shows as a bright arc moving outward. Frames after now are a forecast; every 3rd hourly
            frame shown.
          </p>
        </>
      ) : (
        <p className="small muted">{en.error ? "Model frames unavailable right now." : "Loading model run…"}</p>
      )}
    </div>
  );
}
