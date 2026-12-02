"use client";

import { useRef } from "react";
import type { FeedStatus } from "@/lib/types";
import { useResource } from "@/lib/useResource";
import { Icon } from "./Icon";

const NAMES: Record<string, string> = {
  kp_3h: "Kp observed",
  kp_forecast: "Kp forecast",
  kp_1m: "Kp estimate",
  wind: "Solar wind plasma",
  mag: "Solar wind field",
  xrays: "X-ray flux",
  flares: "Latest flare",
  ovation: "Aurora model",
  scales: "NOAA scales",
  alerts: "NOAA notices",
  hemi_power: "Auroral power",
  dst: "Dst index",
  protons: "Protons",
  regions: "Active regions",
  flares7: "Flare log",
  f107: "F10.7 flux",
  outlook27: "27-day outlook",
  discussion: "Forecast discussion",
  enlil: "WSA-Enlil model",
  cme: "CMEs (DONKI)",
};

function name(id: string) {
  if (id.startsWith("sunmovie_")) return `SDO movie ${id.slice(9)}`;
  if (id.startsWith("sun_")) return `SDO image ${id.slice(4)}`;
  return NAMES[id] ?? id;
}

export function StatusFooter({ attribution }: { attribution: string[] }) {
  const ref = useRef<HTMLElement>(null);
  const h = useResource<{ version: string; feeds: { id: string; status: FeedStatus; dataAgeSeconds: number | null }[] }>("/v1/health", {
    every: 2 * 60_000,
    lazyRef: ref,
  });
  const word: Record<FeedStatus, string> = { fresh: "live", stale: "out of date", down: "unavailable" };
  const mark = { fresh: "check", stale: "warn", down: "x" } as const;
  const feeds = h.data?.feeds ?? [];
  const counts = feeds.reduce((m, f) => ({ ...m, [f.status]: (m[f.status] ?? 0) + 1 }), {} as Record<string, number>);
  return (
    <footer className="footer" ref={ref}>
      <div className="wrap">
        <div className="label">
          Data status · {feeds.length ? `${counts.fresh ?? 0} of ${feeds.length} feeds live` : "checking…"}
        </div>
        <ul className="feeds">
          {feeds.map((f) => (
            <li key={f.id} className={f.status}>
              <Icon name={mark[f.status]} size={12} />
              {name(f.id)}: {word[f.status]}
            </li>
          ))}
        </ul>
        {attribution.map((a) => (
          <p key={a} style={{ margin: "4px 0" }}>
            {a}
          </p>
        ))}
        <p style={{ marginTop: 14 }}>
          SolarRadar is independent and open source (Apache-2.0), not affiliated with or endorsed by NOAA, NASA or Open-Meteo. Every
          value shows its own time; nothing is estimated in place of a missing measurement.
        </p>
        <nav className="sitemap-row" aria-label="Site">
          <a href="/">Live dashboard</a>
          <a href="/now">Where is the aurora right now?</a>
          <a href="/aurora">Aurora by city</a>
          <a href="/learn">Learn: Kp, Bz and forecasts</a>
          <a href="/learn/great-storms">Great storms</a>
        </nav>
        <p style={{ display: "flex", gap: 20, marginTop: 10, flexWrap: "wrap" }}>
          <a href="/status">Data status &amp; verification</a>
          <a href="/developers">API for developers</a>
          <a href="/feed.xml">Alerts feed (Atom)</a>
          <a href="/privacy">Privacy</a>
          <a href="/api/v1/health">Raw feed health (JSON)</a>
          <span className="faint">API {h.data?.version ?? ""}</span>
        </p>
      </div>
    </footer>
  );
}
