"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AuroraPointResponse,
  FeedStatus,
  KpResponse,
  NowResponse,
  Place,
  SolarWindResponse,
} from "@/lib/types";
import {
  bzLabel,
  formatLat,
  formatLon,
  formatUTC,
  kpLabel,
  kpThirds,
  relativeTime,
  roundCoord,
  speedLabel,
} from "@/lib/format";
import { PLACES } from "@/lib/places";
import { AsOf } from "./AsOf";
import { AuroraMap } from "./AuroraMap";
import { HorizonSky } from "./HorizonSky";
import { KpChart } from "./KpChart";
import { WindChart } from "./WindChart";

const API = "/api/v1";
const LIVE_MS = 60_000;
const SERIES_MS = 5 * 60_000;

// ---------- small storage helpers (per-viewer conveniences only) ----------

function load<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / storage blocked: the app works without it */
  }
}

async function fetchJSON<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${API}${path}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Runs fn now and every ms while the tab is visible; refreshes on return. */
function useVisiblePolling(fn: () => void, ms: number) {
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(id);
      id = setInterval(fn, ms);
    };
    const onVis = () => {
      if (document.hidden) clearInterval(id);
      else {
        fn();
        start();
      }
    };
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [fn, ms]);
}

// ---------- the dashboard ----------

export function Dashboard({
  initialNow,
  initialKp,
  initialWind,
  loadError,
}: {
  initialNow: NowResponse | null;
  initialKp: KpResponse | null;
  initialWind: SolarWindResponse | null;
  loadError: string | null;
}) {
  const [data, setData] = useState(initialNow);
  const [kp, setKp] = useState(initialKp);
  const [wind, setWind] = useState(initialWind);
  const [place, setPlace] = useState<Place | null>(null);
  const [point, setPoint] = useState<AuroraPointResponse | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [theme, setTheme] = useState<"night" | "red">("night");
  const [band, setBand] = useState("0193");
  // Client clock for relative times. Null during SSR so markup matches.
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    const p = load<Place>("sr.place");
    if (p && Number.isInteger(p.lat) && Number.isInteger(p.lon)) setPlace(p);
    if (load<string>("sr.theme") === "red") setTheme("red");
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme === "red" ? "red" : "";
    save("sr.theme", theme);
  }, [theme]);

  const refreshLive = useCallback(async () => {
    const n = await fetchJSON<NowResponse>("/now");
    if (n) setData(n);
    if (place) {
      const p = await fetchJSON<AuroraPointResponse>(`/aurora/point?lat=${place.lat}&lon=${place.lon}`);
      if (p) setPoint(p);
    }
  }, [place]);

  const refreshSeries = useCallback(async () => {
    const [k, w] = await Promise.all([
      fetchJSON<KpResponse>("/kp"),
      fetchJSON<SolarWindResponse>("/solarwind?hours=6"),
    ]);
    if (k) setKp(k);
    if (w) setWind(w);
  }, []);

  useVisiblePolling(refreshLive, LIVE_MS);
  useVisiblePolling(refreshSeries, SERIES_MS);

  // New place → fetch its verdict immediately.
  useEffect(() => {
    if (!place) return;
    save("sr.place", place);
    let live = true;
    setPoint(null);
    fetchJSON<AuroraPointResponse>(`/aurora/point?lat=${place.lat}&lon=${place.lon}`).then((p) => {
      if (live) setPoint(p);
    });
    return () => {
      live = false;
    };
  }, [place]);

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) {
      setGeoMsg("This browser can't share location. Pick a place from the list instead.");
      return;
    }
    setGeoMsg("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Round to whole degrees BEFORE storing or sending anywhere (D-006).
        const lat = roundCoord(pos.coords.latitude);
        const lon = roundCoord(pos.coords.longitude);
        setPlace({ lat, lon, label: `your location (near ${formatLat(lat)} ${formatLon(lon)})` });
        setGeoMsg(null);
      },
      (err) => {
        setGeoMsg(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was denied. Pick a place from the list instead."
            : "Couldn't get your location. Pick a place from the list instead.",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 30 * 60_000 },
    );
  };

  // A tap on the map answers in the hero, so bring the verdict into view.
  const pickFromMap = (p: Place) => {
    setPlace(p);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("verdict-heading")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  const verdict = point?.verdict ?? null;

  // A storm watch worth surfacing: NOAA forecasts G1+ in the next days, or a
  // recent geomagnetic WATCH/WARNING/ALERT.
  const watch = useMemo(() => {
    if (!data) return null;
    const g = (data.scales.days ?? []).filter((d) => d.offset >= 1 && (d.g ?? 0) >= 1);
    const recent = data.alerts.items.find(
      (a) =>
        (a.kind === "WATCH" || a.kind === "WARNING" || a.kind === "ALERT") &&
        /geomagnetic/i.test(a.title) &&
        Date.now() - new Date(a.issued).getTime() < 48 * 3600_000,
    );
    if (g.length === 0 && !recent) return null;
    const peak = g.reduce((m, d) => ((d.g ?? 0) > (m?.g ?? 0) ? d : m), g[0]);
    return { peak, recent };
  }, [data]);

  if (!data) {
    return (
      <main className="page">
        <Topbar theme={theme} setTheme={setTheme} />
        <div className="unavailable" role="alert">
          <h1 style={{ fontSize: "var(--step-2)", marginTop: 0 }}>Live data is unavailable right now</h1>
          <p>
            {loadError ?? "The data service didn't respond."} SolarRadar never shows estimated or placeholder values in
            place of real measurements, so there is nothing to display until the connection recovers. This page retries
            every minute.
          </p>
          {process.env.NODE_ENV === "development" && (
            <p className="notice" style={{ padding: 0 }}>
              Developer note: the Go data service isn&apos;t answering on port 8080. Start it with{" "}
              <code>make ingest</code> (or <code>make dev</code> for both services) and this page recovers within a minute.
            </p>
          )}
        </div>
      </main>
    );
  }

  const sw = data.solarWind;
  const sun = data.sun.find((s) => s.band === band) ?? data.sun[0];

  return (
    <main className="page">
      <Topbar theme={theme} setTheme={setTheme} />

      <section className="hero" aria-labelledby="verdict-heading">
        <HorizonSky verdict={verdict} />
        <div className="verdict" aria-live="polite">
          {place ? (
            verdict ? (
              <>
                <h1 id="verdict-heading">{verdict.headline}</h1>
                <p>{verdict.reason}</p>
                <p className="provenance">
                  For {place.label}. Modeled by {verdict.model} for {formatUTC(verdict.forecastTime, now ?? undefined)},
                  from solar wind measured {formatUTC(verdict.observationTime, now ?? undefined)}. A forecast, not a
                  guarantee.
                  {point?.status === "stale" && <strong> ⚠ The model run is out of date.</strong>}
                </p>
              </>
            ) : point && point.status === "down" ? (
              <>
                <h1 id="verdict-heading">The aurora forecast is unavailable</h1>
                <p>We haven't received a current model run from NOAA. We'll show a verdict as soon as one arrives.</p>
              </>
            ) : (
              <h1 id="verdict-heading">Checking the sky over {place.label}…</h1>
            )
          ) : (
            <>
              <h1 id="verdict-heading">Can you see the aurora tonight?</h1>
              <p>
                Pick a place or share your location. We round it to the nearest whole degree (about 100 km) before it
                leaves your device.
              </p>
            </>
          )}
        </div>
        <div className="place-controls">
          <button className="button" type="button" onClick={useMyLocation}>
            Use my location
          </button>
          <label className="visually-hidden" htmlFor="place">
            Choose a place
          </label>
          <select
            id="place"
            value={place && PLACES.some((p) => p.label === place.label) ? place.label : ""}
            onChange={(e) => {
              const p = PLACES.find((x) => x.label === e.target.value);
              if (p) setPlace(p);
            }}
          >
            <option value="" disabled>
              Choose a place
            </option>
            {PLACES.map((p) => (
              <option key={p.label} value={p.label}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        {geoMsg && (
          <p className="notice" role="status">
            {geoMsg}
          </p>
        )}
      </section>

      {watch && (
        <div className="watch" role="note">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" />
          </svg>
          <div>
            <strong>
              {watch.peak
                ? `NOAA forecasts G${watch.peak.g} (${watch.peak.gText ?? "storm"}) geomagnetic storm conditions on ${new Date(
                    watch.peak.time,
                  ).toUTCString().slice(0, 11)}`
                : watch.recent?.title}
            </strong>
            <p>
              Storms push the aurora toward the equator. Check back as the date approaches; we'll update this page as
              NOAA revises the forecast.
              {watch.recent && ` Latest notice: ${watch.recent.title} (issued ${formatUTC(watch.recent.issued, now ?? undefined)}).`}
            </p>
          </div>
        </div>
      )}

      <div className="layout">
        <AuroraMap place={place} onPick={pickFromMap} theme={theme} now={now} />

        <section className="section" aria-labelledby="cond-h">
          <h2 id="cond-h">Conditions now</h2>
          <p className="lede">What NOAA is measuring between the Sun and Earth, and what it means for aurora.</p>
          <dl className="readouts">
            <div className="readout">
              <dt>Geomagnetic activity (Kp, 3-hour observed)</dt>
              <dd>
                {data.kp.latest ? (
                  <>
                    <span className="value">{kpThirds(data.kp.latest.kp)}</span>
                    <span className="meaning">{kpLabel(data.kp.latest.kp)}</span>
                  </>
                ) : (
                  <span className="value">—</span>
                )}
              </dd>
              <AsOf
                time={data.kp.latest?.time}
                status={data.kp.status}
                now={now}
                prefix="for the 3 hours from"
              />
              {data.kpEstimate.latest && data.kpEstimate.status !== "down" && (
                <span className="asof">
                  NOAA 1-minute estimate: {kpThirds(data.kpEstimate.latest.kp)} at{" "}
                  {formatUTC(data.kpEstimate.latest.time, now ?? undefined)}
                </span>
              )}
            </div>

            <div className="readout">
              <dt>Highest Kp forecast in the next 24 hours</dt>
              <dd>
                {data.kpOutlook.max24h ? (
                  <>
                    <span className="value">{kpThirds(data.kpOutlook.max24h.kp)}</span>
                    <span className="meaning">{kpLabel(data.kpOutlook.max24h.kp)}</span>
                  </>
                ) : (
                  <span className="value">—</span>
                )}
              </dd>
              {data.kpOutlook.max24h ? (
                <span className="asof">
                  NOAA {data.kpOutlook.max24h.kind === "predicted" ? "forecast" : "estimate"} for the 3 hours from{" "}
                  {formatUTC(data.kpOutlook.max24h.time, now ?? undefined)}
                </span>
              ) : (
                <AsOf time={null} status={data.kpOutlook.status} now={now} />
              )}
            </div>

            <div className="readout">
              <dt>Solar wind speed and density</dt>
              <dd>
                {sw.speed != null ? (
                  <>
                    <span className="value">{Math.round(sw.speed)}</span>
                    <span className="unit">km/s</span>
                    <span className="meaning">
                      {speedLabel(sw.speed)}
                      {sw.density != null ? `, ${sw.density.toFixed(1)} protons/cm³` : ""}
                    </span>
                  </>
                ) : (
                  <span className="value">—</span>
                )}
              </dd>
              <AsOf time={sw.plasmaTime} status={sw.plasma.status} now={now} source={sw.spacecraft ? `${sw.spacecraft} spacecraft` : undefined} />
            </div>

            <div className="readout">
              <dt>Magnetic field direction (Bz)</dt>
              <dd>
                {sw.bzGsm != null ? (
                  <>
                    <span className="value">{sw.bzGsm > 0 ? "+" : ""}{sw.bzGsm.toFixed(1)}</span>
                    <span className="unit">nT</span>
                    <span className="meaning">
                      {bzLabel(sw.bzGsm)}
                      {sw.bt != null ? `, total ${sw.bt.toFixed(1)} nT` : ""}
                    </span>
                  </>
                ) : (
                  <span className="value">—</span>
                )}
              </dd>
              <AsOf time={sw.magTime} status={sw.mag.status} now={now} />
            </div>

            <div className="readout">
              <dt>Solar X-rays (flare class)</dt>
              <dd>
                {data.xray.class ? (
                  <>
                    <span className="value">{data.xray.class}</span>
                    {data.xray.latestFlare?.latestEvent && (
                      <span className="meaning">
                        latest flare peaked {data.xray.latestFlare.latestEvent.maxClass}
                        {data.xray.latestFlare.latestEvent.end ? "" : " (in progress)"}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="value">—</span>
                )}
              </dd>
              <AsOf
                time={data.xray.time}
                status={data.xray.status}
                now={now}
                source={data.xray.satellite ? `GOES-${data.xray.satellite}` : undefined}
              />
            </div>
          </dl>
        </section>

        <section className="section" aria-labelledby="kp-h">
          <h2 id="kp-h">Kp: past 3 days and NOAA forecast</h2>
          <p className="lede">
            Kp runs from 0 (calm) to 9 (extreme storm). Around Kp 5, aurora reaches mid-latitudes like Scotland, southern
            Scandinavia and the northern US.
          </p>
          {kp && kp.forecast.points.length > 0 && now ? (
            <KpChart points={kp.forecast.points} now={now} />
          ) : (
            <AsOf time={null} status={kp?.forecast.status ?? "down"} now={now} />
          )}
        </section>

        <section className="section" aria-labelledby="wind-h">
          <h2 id="wind-h">Solar wind, last 6 hours</h2>
          <p className="lede">
            Measured about 1.5 million km upstream, roughly 30–60 minutes before it reaches Earth. Fast wind with Bz
            pointing south (below the dashed line) feeds aurora.
          </p>
          {wind && wind.points.length > 1 ? (
            <WindChart rows={wind.points} />
          ) : (
            <AsOf time={null} status={wind?.plasma.status ?? "down"} now={now} />
          )}
        </section>

        <section className="section" aria-labelledby="sun-h">
          <h2 id="sun-h">The Sun right now</h2>
          <div className="sun">
            <div>
              <div className="tabs" role="group" aria-label="Wavelength">
                {data.sun.map((s) => (
                  <button
                    key={s.band}
                    type="button"
                    className="button"
                    aria-pressed={s.band === band}
                    onClick={() => setBand(s.band)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {sun && sun.url ? (
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api${sun.url}`} alt={`The Sun in ${sun.label}: ${sun.description}`} loading="lazy" decoding="async" />
                  <figcaption>
                    {sun.description}.{" "}
                    <AsOf time={sun.time} status={sun.status} now={now} source="NASA SDO" />
                  </figcaption>
                </figure>
              ) : (
                <AsOf time={null} status="down" now={now} />
              )}
            </div>
          </div>
        </section>

        <section className="section" aria-labelledby="alerts-h">
          <h2 id="alerts-h">Latest NOAA notices</h2>
          {data.alerts.items.length === 0 ? (
            <p className="lede">No recent watches, warnings or alerts.</p>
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
        </section>
      </div>

      <Footer data={data} />
    </main>
  );
}

function Topbar({ theme, setTheme }: { theme: "night" | "red"; setTheme: (t: "night" | "red") => void }) {
  return (
    <header className="topbar">
      <a className="wordmark" href="/">
        SolarRadar <span>aurora &amp; space weather</span>
      </a>
      <button
        className="button"
        type="button"
        aria-pressed={theme === "red"}
        onClick={() => setTheme(theme === "red" ? "night" : "red")}
        title="Red light keeps your eyes adjusted to the dark"
      >
        {theme === "red" ? "Night vision on" : "Night vision"}
      </button>
    </header>
  );
}

const FEED_NAMES: Record<string, string> = {
  kp_3h: "Kp observed",
  kp_forecast: "Kp forecast",
  kp_1m: "Kp estimate",
  wind: "Solar wind plasma",
  mag: "Solar wind field",
  xrays: "X-ray flux",
  flares: "Flare events",
  ovation: "Aurora model",
  scales: "NOAA scales",
  alerts: "NOAA notices",
};

function Footer({ data }: { data: NowResponse }) {
  const feeds: { id: string; status: FeedStatus }[] = [
    { id: "kp_3h", status: data.kp.status },
    { id: "kp_forecast", status: data.kpOutlook.status },
    { id: "kp_1m", status: data.kpEstimate.status },
    { id: "wind", status: data.solarWind.plasma.status },
    { id: "mag", status: data.solarWind.mag.status },
    { id: "xrays", status: data.xray.status },
    { id: "flares", status: data.xray.flaresFeed.status },
    // Older API builds lack this field; show nothing rather than guess.
    ...(data.aurora ? [{ id: "ovation", status: data.aurora.status }] : []),
    { id: "scales", status: data.scales.status },
    { id: "alerts", status: data.alerts.status },
  ];
  const word: Record<FeedStatus, string> = { fresh: "up to date", stale: "out of date", down: "unavailable" };
  const mark: Record<FeedStatus, string> = { fresh: "✓", stale: "!", down: "✕" };
  return (
    <footer className="footer">
      <p style={{ margin: 0 }}>Data status</p>
      <ul className="feeds">
        {feeds.map((f) => (
          <li key={f.id} style={{ color: f.status === "fresh" ? undefined : f.status === "stale" ? "var(--warn)" : "var(--danger)" }}>
            <span aria-hidden="true">{mark[f.status]}</span> {FEED_NAMES[f.id]}: {word[f.status]}
          </li>
        ))}
      </ul>
      {data.attribution.map((a) => (
        <p key={a} style={{ margin: "4px 0" }}>
          {a}
        </p>
      ))}
      <p style={{ marginTop: 12 }}>
        SolarRadar is independent and open source (Apache-2.0), not affiliated with NOAA or NASA.{" "}
      </p>
      <p style={{ display: "flex", gap: 20 }}>
        <a href="/privacy">Privacy</a>
        <a href="/api/v1/health">Raw feed health (JSON)</a>
      </p>
    </footer>
  );
}
