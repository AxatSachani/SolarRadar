"use client";

import { useRef } from "react";
import type { DiscussionResponse, Now, Outlook27Response } from "@/lib/types";
import { formatUTC, relativeTime } from "@/lib/format";
import { useResource } from "@/lib/useResource";

const G_WORD = ["none", "minor", "moderate", "strong", "severe", "extreme"];

export function ForecastPanel({ data, now }: { data: Now; now: Date | null }) {
  const lazy = useRef<HTMLDivElement>(null);
  const disc = useResource<DiscussionResponse>("/v1/space/discussion", { every: 30 * 60_000, lazyRef: lazy });
  const o27 = useResource<Outlook27Response>("/v1/space/outlook27", { every: 6 * 3600_000, lazyRef: lazy });
  const days = (data.scales.days ?? []).filter((d) => d.offset >= 1);

  return (
    <div className="grid" ref={lazy}>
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
