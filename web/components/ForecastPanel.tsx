"use client";

import { useRef } from "react";
import type { DiscussionResponse, Now, Outlook27Response } from "@/lib/types";
import { formatUTC, gScale, relativeTime } from "@/lib/format";
import { IMPACTS, rScale } from "@/lib/scales";
import { useResource } from "@/lib/useResource";
import { ForecastSkill } from "./ForecastSkill";

const G_WORD = ["none", "minor", "moderate", "strong", "severe", "extreme"];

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
    { k: "R" as const, lvl: data.xray.flux != null ? rScale(data.xray.flux) : null, src: data.xray.class ? `X-ray ${data.xray.class}` : "X-ray unavailable", status: data.xray.status },
    { k: "S" as const, lvl: data.protons.sScale, src: data.protons.p10 != null ? `≥10 MeV protons ${data.protons.p10.toPrecision(2)} pfu` : "protons unavailable", status: data.protons.status },
    { k: "G" as const, lvl: data.kpEstimate.latest ? gScale(data.kpEstimate.latest.kp) : null, src: data.kpEstimate.latest ? `Kp ≈ ${data.kpEstimate.latest.kp.toFixed(1)}` : "Kp unavailable", status: data.kpEstimate.status },
  ];

  return (
    <div className="grid" ref={lazy}>
      <div className="panel">
        <div className="panel-head">
          <h3>What the levels mean right now</h3>
          <span className="small faint">NOAA scales, derived from the live measurements with NOAA&apos;s thresholds</span>
        </div>
        <div className="grid three">
          {now3.map(({ k, lvl, src, status }) => (
            <div key={k} className="scale-card">
              <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                <span className={`scale-level ${lvl != null && lvl >= 3 ? "hi" : lvl != null && lvl >= 1 ? "mid" : ""}`}>
                  {lvl != null ? `${k}${lvl}` : "—"}
                </span>
                <strong>{IMPACTS[k].name}</strong>
              </div>
              <p className="small" style={{ marginTop: 6 }}>{lvl != null ? IMPACTS[k].levels[lvl] : "Measurement unavailable right now."}</p>
              <p className="small faint" style={{ marginTop: 6 }}>
                Affects: {IMPACTS[k].who}. From {src}
                {status !== "fresh" ? " (out of date)" : ""}.
              </p>
            </div>
          ))}
        </div>
        <p className="provenance" style={{ marginTop: 10 }}>
          Aurora latitudes in the G descriptions follow NOAA&apos;s scale table (where aurora is commonly seen). SolarRadar&apos;s
          &quot;Kp needed&quot; uses a horizon-view rule of thumb, which reaches about 3° farther from the pole.
        </p>
      </div>

      {probs.data && probs.data.days.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h3>NOAA storm probabilities, next 3 days</h3>
            {probs.data.issued && <span className="chip">issued {formatUTC(probs.data.issued, now ?? undefined)}</span>}
          </div>
          <div className="grid three">
            {probs.data.days.map((d) => (
              <div key={d.date} className="prob-day">
                <strong>{new Date(d.date + "T12:00:00Z").toUTCString().slice(0, 11)}</strong>
                {(
                  [
                    ["Active (Kp 4)", d.active, "var(--text-3)"],
                    ["Minor storm (G1)", d.minor, "var(--aurora)"],
                    ["Moderate storm (G2)", d.moderate, "var(--warn)"],
                    ["Strong–extreme (G3+)", d.strong, "var(--aurora-high)"],
                  ] as [string, number, string][]
                ).map(([label, v, color]) => (
                  <div key={label} className="prob-row">
                    <span className="small">{label}</span>
                    <span className="prob-bar" aria-hidden="true">
                      <i style={{ width: `${v}%`, background: color }} />
                    </span>
                    <span className="mono small" style={{ textAlign: "right" }}>
                      {v}%
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="provenance" style={{ marginTop: 8 }}>
            NOAA SWPC 3-day geomagnetic forecast: the chance that each UTC day reaches each level. A G1 storm typically brings
            aurora to about 60° magnetic latitude, G2 to 55°, G3 to 50°.
          </p>
        </div>
      )}

      <div className="grid three">
        {days.map((d) => (
          <div className="panel" key={d.offset}>
            <div className="panel-head">
              <h3>{new Date(d.time).toUTCString().slice(0, 11)}</h3>
              <span className={`chip ${(d.g ?? 0) >= 1 ? "aurora" : ""}`}>G{d.g ?? 0} {G_WORD[d.g ?? 0]}</span>
            </div>
            <dl className="kv">
              <dt>Geomagnetic storm</dt>
              <dd>{(d.g ?? 0) >= 1 ? `G${d.g} (${d.gText ?? G_WORD[d.g ?? 0]}) expected` : "none expected"}</dd>
              <dt>Radio blackout</dt>
              <dd>{d.rMinorProb != null ? `${d.rMinorProb}% minor (R1–R2) · ${d.rMajorProb}% major (R3+)` : "—"}</dd>
              <dt>Radiation storm</dt>
              <dd>{d.sProb != null ? `${d.sProb}% chance (S1+)` : "—"}</dd>
            </dl>
          </div>
        ))}
      </div>

      <div className="grid wide-left">
        <div className="panel disc">
          <div className="panel-head">
            <h3>From NOAA&apos;s forecasters</h3>
            {disc.data?.issued && (
              <span className="chip">
                issued {formatUTC(disc.data.issued, now ?? undefined)}
                {now && ` · ${relativeTime(disc.data.issued, now)}`}
              </span>
            )}
          </div>
          {disc.data && disc.data.sections.length > 0 ? (
            disc.data.sections.map((s) => (
              <div key={s.title} style={{ marginBottom: 14 }}>
                <h4>{s.title}</h4>
                {s.forecast && (
                  <p>
                    <span className="chip aurora tag">forecast</span>
                    {s.forecast}
                  </p>
                )}
                {s.summary && (
                  <p>
                    <span className="chip tag">past 24 h</span>
                    {s.summary}
                  </p>
                )}
              </div>
            ))
          ) : (
            <p className="small muted">{disc.error ? "The forecast discussion is unavailable right now." : "Loading…"}</p>
          )}
          <p className="provenance">NOAA SWPC Forecast Discussion, quoted verbatim (line breaks joined).</p>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Official notices</h3>
          </div>
          {data.alerts.items.length === 0 ? (
            <p className="small muted">No recent watches, warnings or alerts.</p>
          ) : (
            <ul className="alerts">
              {data.alerts.items.map((a) => (
                <li key={`${a.id}-${a.issued}`}>
                  <details>
                    <summary>
                      <strong>{a.title || `${a.kind} (${a.id})`}</strong>
                      <span className="when">Issued {formatUTC(a.issued, now ?? undefined)}</span>
                    </summary>
                    <pre>{a.message}</pre>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ForecastSkill now={now} />

      <div className="panel">
        <div className="panel-head">
          <h3>27-day outlook: plan a trip</h3>
          {o27.data?.issued && <span className="chip">NOAA, issued {o27.data.issued.slice(0, 10)}</span>}
        </div>
        {o27.data && o27.data.days.length > 0 ? <Calendar days={o27.data.days} now={now} /> : <p className="small muted">Loading…</p>}
        <p className="provenance" style={{ marginTop: 8 }}>
          Largest Kp NOAA expects each day, based largely on the Sun&apos;s 27-day rotation (recurring coronal holes). Useful for
          spotting likely-active periods weeks ahead; far less reliable than the 3-day forecast. Highlighted: Kp ≥ 5 (G1+).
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
