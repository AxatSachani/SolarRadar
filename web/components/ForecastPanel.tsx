"use client";

import { useRef } from "react";
import type { DiscussionResponse, Now, Outlook27Response } from "@/lib/types";
import { formatUTC, gScale, relativeTime } from "@/lib/format";
import { IMPACTS, rScale } from "@/lib/scales";
import { useResource } from "@/lib/useResource";
import { ForecastSkill } from "./ForecastSkill";

export function ForecastPanel({ data, now }: { data: Now; now: Date | null }) {
  const lazy = useRef<HTMLDivElement>(null);
  const disc = useResource<DiscussionResponse>("/v1/space/discussion", { every: 30 * 60_000, lazyRef: lazy });
  const o27 = useResource<Outlook27Response>("/v1/space/outlook27", { every: 6 * 3600_000, lazyRef: lazy });
  const probs = useResource<{ issued: string | null; days: { date: string; active: number; minor: number; moderate: number; strong: number }[] }>(
    "/v1/space/stormprob",
    { every: 30 * 60_000, lazyRef: lazy },
  );
  const days = (data.scales.days ?? []).filter((d) => d.offset >= 1);

  // Current levels from live measurements (NOAA thresholds).
  const now3 = [
    {
      k: "R" as const,
      lvl: data.xray.flux != null ? rScale(data.xray.flux) : null,
      src: data.xray.class ? `X-ray ${data.xray.class}` : "X-ray unavailable",
      status: data.xray.status,
    },
    {
      k: "S" as const,
      lvl: data.protons.sScale,
      src: data.protons.p10 != null ? `≥10 MeV protons ${data.protons.p10.toPrecision(2)} pfu` : "protons unavailable",
      status: data.protons.status,
    },
    {
      k: "G" as const,
      lvl: data.kpEstimate.latest ? gScale(data.kpEstimate.latest.kp) : null,
      src: data.kpEstimate.latest ? `Kp ≈ ${data.kpEstimate.latest.kp.toFixed(1)}` : "Kp unavailable",
      status: data.kpEstimate.status,
    },
  ];

  // 3-day probability matrix: NOAA's storm odds + R/S odds in one grid.
  const pd = probs.data?.days ?? [];
  const colDays = pd.length ? pd.map((d) => d.date) : days.map((d) => d.time.slice(0, 10));
  const sFor = (date: string) => days.find((d) => d.time.slice(0, 10) === date);
  const ROWS: { label: string; sub: string; tone: string; get: (date: string) => number | null }[] = [
    { label: "Active", sub: "Kp 4", tone: "var(--text-2)", get: (dt) => pd.find((x) => x.date === dt)?.active ?? null },
    { label: "G1 minor", sub: "Kp 5 · aurora ~60° mag", tone: "var(--aurora)", get: (dt) => pd.find((x) => x.date === dt)?.minor ?? null },
    { label: "G2 moderate", sub: "Kp 6 · ~55° mag", tone: "var(--warn)", get: (dt) => pd.find((x) => x.date === dt)?.moderate ?? null },
    { label: "G3+ strong", sub: "Kp 7+ · ~50° mag", tone: "var(--aurora-high)", get: (dt) => pd.find((x) => x.date === dt)?.strong ?? null },
    { label: "R1–R2", sub: "minor radio blackout", tone: "var(--accent)", get: (dt) => sFor(dt)?.rMinorProb ?? null },
    { label: "R3+", sub: "major radio blackout", tone: "var(--accent)", get: (dt) => sFor(dt)?.rMajorProb ?? null },
    { label: "S1+", sub: "radiation storm", tone: "var(--accent)", get: (dt) => sFor(dt)?.sProb ?? null },
  ];
  const ORDER = ["Geospace", "Solar Wind", "Solar Activity", "Energetic Particle"];
  const sections = [...(disc.data?.sections ?? [])].sort((a, b) => ((ORDER.indexOf(a.title) + 99) % 99) - ((ORDER.indexOf(b.title) + 99) % 99));

  return (
    <div className="grid" ref={lazy}>
      <div className="panel">
        <div className="panel-head">
          <h3>Storm levels right now</h3>
          <span className="small faint">NOAA scales from live measurements, with NOAA&apos;s thresholds</span>
        </div>
        <div className="scale-tiles">
          {now3.map(({ k, lvl, src, status }) => (
            <details key={k} className={`scale-tile lv-${lvl == null ? "na" : lvl >= 3 ? "hi" : lvl >= 1 ? "mid" : "0"}`}>
              <summary>
                <span className="tile-letter" aria-hidden="true">
                  {k}
                  <b>{lvl ?? "–"}</b>
                </span>
                <span className="tile-text">
                  <strong>{IMPACTS[k].name}</strong>
                  <span>{lvl != null ? IMPACTS[k].levels[lvl] : "Measurement unavailable right now."}</span>
                  <span className="faint">
                    {src}
                    {status !== "fresh" ? " · out of date" : ""}
                  </span>
                </span>
              </summary>
              <p className="small">Affects: {IMPACTS[k].who}.</p>
            </details>
          ))}
        </div>
        <p className="provenance" style={{ marginTop: 10 }}>
          Tap a tile for who is affected. Aurora latitudes follow NOAA&apos;s scale table; SolarRadar&apos;s &quot;Kp needed&quot; uses a horizon-view rule of
          thumb, about 3° farther from the pole.
        </p>
      </div>

      <div className="grid wide-left">
        <div className="panel">
          <div className="panel-head">
            <h3>Chances, next 3 days</h3>
            {probs.data?.issued && <span className="chip">issued {formatUTC(probs.data.issued, now ?? undefined)}</span>}
          </div>
          {colDays.length === 0 ? (
            <p className="small muted">{probs.error ? "NOAA's 3-day forecast is unavailable right now." : "Loading…"}</p>
          ) : (
            <div className="heat" role="table" aria-label="NOAA probabilities by day">
              <div className="heat-row heat-headrow" role="row">
                <span role="columnheader" className="heat-corner" />
                {colDays.map((dt) => (
                  <span key={dt} role="columnheader" className="heat-day">
                    {new Date(`${dt}T12:00:00Z`).toUTCString().slice(0, 3)}
                    <small>{new Date(`${dt}T12:00:00Z`).toUTCString().slice(5, 11)}</small>
                  </span>
                ))}
              </div>
              {ROWS.map((r, ri) => (
                <div key={r.label} className={`heat-row ${ri === 4 ? "heat-gap" : ""}`} role="row">
                  <span role="rowheader" className="heat-label">
                    <b>{r.label}</b>
                    <small>{r.sub}</small>
                  </span>
                  {colDays.map((dt) => {
                    const v = r.get(dt);
                    return (
                      <span
                        key={dt}
                        role="cell"
                        className="heat-cell"
                        style={{ ["--p" as string]: `${v == null ? 0 : Math.max(6, v)}%`, ["--c" as string]: r.tone }}
                        aria-label={`${r.label} ${dt}: ${v == null ? "no data" : `${v}%`}`}
                      >
                        {v == null ? "—" : `${v}%`}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          <p className="provenance" style={{ marginTop: 8 }}>
            NOAA SWPC 3-day forecast: the chance that each UTC day reaches each level. Shading follows the number.
          </p>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Official notices</h3>
            <span className="small faint">{data.alerts.items.length} recent</span>
          </div>
          {data.alerts.items.length === 0 ? (
            <p className="small muted">No recent watches, warnings or alerts.</p>
          ) : (
            <ol className="notices">
              {data.alerts.items.map((a) => {
                const kind = (a.title.match(/^(EXTENDED WARNING|WARNING|WATCH|ALERT|SUMMARY|CANCEL\w*)/i)?.[1] ?? a.kind ?? "NOTICE").toUpperCase();
                const t = kind.includes("WATCH") ? "watch" : kind.includes("WARNING") ? "warning" : kind.includes("ALERT") ? "alert" : "summary";
                return (
                  <li key={`${a.id}-${a.issued}`} className={`notice-${t}`}>
                    <details>
                      <summary>
                        <span className="notice-kind">{kind.replace("EXTENDED ", "EXT. ")}</span>
                        <span className="notice-title">{a.title.replace(/^(EXTENDED WARNING|WARNING|WATCH|ALERT|SUMMARY):\s*/i, "") || a.id}</span>
                        <span className="notice-when">
                          {now ? relativeTime(a.issued, now) : formatUTC(a.issued)} · {formatUTC(a.issued, now ?? undefined)}
                        </span>
                      </summary>
                      <pre>{a.message}</pre>
                    </details>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      <div className="panel disc">
        <div className="panel-head">
          <h3>What NOAA&apos;s forecasters say</h3>
          {disc.data?.issued && (
            <span className="chip">
              issued {formatUTC(disc.data.issued, now ?? undefined)}
              {now && ` · ${relativeTime(disc.data.issued, now)}`}
            </span>
          )}
        </div>
        {sections.length > 0 ? (
          <div className="disc-grid">
            {sections.map((sct) => (
              <article key={sct.title} className={`disc-card ${sct.title === "Geospace" ? "lead" : ""}`}>
                <h4>{sct.title === "Geospace" ? "Geospace · what matters for aurora" : sct.title}</h4>
                {sct.forecast && <p>{sct.forecast}</p>}
                {sct.summary && (
                  <details>
                    <summary>Past 24 hours</summary>
                    <p>{sct.summary}</p>
                  </details>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="small muted">{disc.error ? "The forecast discussion is unavailable right now." : "Loading…"}</p>
        )}
        <p className="provenance">NOAA SWPC Forecast Discussion, quoted verbatim (line breaks joined).</p>
      </div>

      <ForecastSkill now={now} />

      <div className="panel">
        <div className="panel-head">
          <h3>27-day outlook: plan a trip</h3>
          {o27.data?.issued && <span className="chip">NOAA, issued {o27.data.issued.slice(0, 10)}</span>}
        </div>
        {o27.data && o27.data.days.length > 0 ? <Calendar days={o27.data.days} now={now} /> : <p className="small muted">Loading…</p>}
        <p className="provenance" style={{ marginTop: 8 }}>
          Largest Kp NOAA expects each day, based largely on the Sun&apos;s 27-day rotation (recurring coronal holes). Useful for spotting likely-active periods
          weeks ahead; far less reliable than the 3-day forecast. Highlighted: Kp ≥ 5 (G1+).
        </p>
      </div>
    </div>
  );
}

function Calendar({ days, now }: { days: Outlook27Response["days"]; now: Date | null }) {
  const first = new Date(days[0].date + "T00:00:00Z");
  const lead = (first.getUTCDay() + 6) % 7; // Monday-first
  const today = now?.toISOString().slice(0, 10);
  return (
    <div className="cal" role="table" aria-label="27-day outlook of largest daily Kp">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
        <div key={d} className="head" role="columnheader">
          {d}
        </div>
      ))}
      {Array.from({ length: lead }, (_, i) => (
        <div key={`x${i}`} />
      ))}
      {days.map((d) => (
        <div
          key={d.date}
          role="cell"
          className={`day ${d.maxKp >= 6 ? "g2" : d.maxKp >= 5 ? "g1" : ""} ${d.date === today ? "today" : ""}`}
          title={`${d.date}: largest Kp ${d.maxKp}, Ap ${d.ap}, F10.7 ${d.f107}`}
        >
          <span className="d">{new Date(d.date + "T00:00:00Z").toUTCString().slice(5, 11)}</span>
          <span className="k">Kp {d.maxKp}</span>
        </div>
      ))}
    </div>
  );
}
