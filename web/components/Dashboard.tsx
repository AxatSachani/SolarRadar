"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type {
  AuroraGridResponse,
  AuroraPointResponse,
  KpResponse,
  Now,
  OutlookResponse,
  RegionsResponse,
  SightingCell,
  SightingsResponse,
} from "@/lib/types";
import { formatLat, formatLon, formatUTC, roundCoord } from "@/lib/format";
import { decodeGrid } from "@/lib/auroraMap";
import { useResource } from "@/lib/useResource";
import { citiesBySlug } from "@/lib/cities";
import { AuroraMap } from "./AuroraMap";
import { CalendarLinks } from "./CalendarLinks";
import { Chain } from "./Chain";
import { NightPlanner } from "./NightPlanner";
import { NowSpots } from "./NowSpots";
import { SkyPanel } from "./SkyPanel";
import { StatusFooter } from "./StatusFooter";
import { Ticker } from "./Ticker";
import { TopBar, type SelectedPlace } from "./TopBar";
import { Logo, SectionHead } from "./ui";
import { LazyMount, Loading } from "./LazyMount";
import { ShareSheet } from "./ShareSheet";
import { freshNights } from "@/lib/nights";
import { placeShare } from "./ShareButton";

// Below-the-fold sections are code-split and mounted near the viewport.
const ClearSkies = dynamic(() => import("./ClearSkies").then((m) => m.ClearSkies), { loading: () => <Loading minHeight={300} /> });
const CmeTracker = dynamic(() => import("./CmeTracker").then((m) => m.CmeTracker), { loading: () => <Loading minHeight={600} /> });
const FieldPanel = dynamic(() => import("./FieldPanel").then((m) => m.FieldPanel), { loading: () => <Loading minHeight={1200} /> });
const ForecastPanel = dynamic(() => import("./ForecastPanel").then((m) => m.ForecastPanel), { loading: () => <Loading minHeight={900} /> });
const MonthPlanner = dynamic(() => import("./MonthPlanner").then((m) => m.MonthPlanner), { loading: () => <Loading minHeight={500} /> });
const SunPanel = dynamic(() => import("./SunPanel").then((m) => m.SunPanel), { loading: () => <Loading minHeight={900} /> });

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

export function Dashboard({
  initialNow,
  initialKp,
  loadError,
}: {
  initialNow: Now | null;
  initialKp: KpResponse | null;
  loadError: string | null;
}) {
  const [theme, setTheme] = useState<"night" | "red">("night");
  const [place, setPlace] = useState<SelectedPlace | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [now, setNow] = useState<Date | null>(null); // null during SSR so markup matches

  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    // A link from a city page (?city=tromso) wins over the remembered place.
    // An alert notification links with ?lat=&lon= (whole degrees).
    const qs = new URLSearchParams(window.location.search);
    const slug = qs.get("city");
    const c = slug ? citiesBySlug.get(slug) : undefined;
    const qLat = Number(qs.get("lat"));
    const qLon = Number(qs.get("lon"));
    const fromLink =
      qs.has("lat") && Number.isInteger(qLat) && Number.isInteger(qLon) && Math.abs(qLat) <= 90 && Math.abs(qLon) <= 180
        ? {
            lat: qLat,
            lon: qLon,
            // A shared or alert link may carry its place name (sanitized, capped).
            label:
              (qs.get("label") ?? "").replace(/[^\p{L}\p{N} ,.'()°-]/gu, "").slice(0, 60).trim() ||
              `Place near ${formatLat(qLat)} ${formatLon(qLon)}`,
          }
        : null;
    const p = c
      ? { lat: Math.round(c.lat), lon: Math.round(c.lon), label: `${c.name}, ${c.region}`, tz: c.tz }
      : fromLink ?? load<SelectedPlace>("sr.place");
    if (p && Number.isInteger(p.lat) && Number.isInteger(p.lon) && typeof p.label === "string") setPlace(p);
    if (load<string>("sr.theme") === "red") setTheme("red");
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme === "red" ? "red" : "";
    save("sr.theme", theme);
  }, [theme]);

  // Offline resilience: the service worker keeps the last real responses.
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const up = () => setOnline(navigator.onLine);
    up();
    window.addEventListener("online", up);
    window.addEventListener("offline", up);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", up);
    };
  }, []);

  // Device clock error, estimated from snapshots: clientNow − generatedAt is
  // (clock skew + snapshot age ≥ 0), so the minimum over the session, ignoring
  // anything > 15 min (that's a stale cached snapshot, not a clock), is the skew.
  const [skewMs, setSkewMs] = useState(0);
  const skewSeen = useMemo(() => ({ min: Infinity }), []);

  // Storm mode: during G1+ conditions refresh twice as often (cheap: CDN-cached).
  const [storm, setStorm] = useState(false);
  const live = useResource<Now>("/v1/now", { every: storm ? 30_000 : 60_000, initial: initialNow });
  useEffect(() => {
    if (!live.data || !navigator.onLine) return;
    const raw = Date.now() - Date.parse(live.data.generatedAt);
    if (Math.abs(raw) <= 15 * 60_000 && raw < skewSeen.min) {
      skewSeen.min = raw;
      setSkewMs(raw);
    }
  }, [live.data, skewSeen]);
  useEffect(() => {
    const kp = live.data?.kpEstimate.latest?.kp ?? 0;
    setStorm(kp >= 5);
    document.documentElement.dataset.storm = kp >= 5 ? "1" : "";
  }, [live.data]);
  const kp = useResource<KpResponse>("/v1/kp", { every: 5 * 60_000, initial: initialKp });
  const grid = useResource<AuroraGridResponse>("/v1/aurora/grid", { every: 5 * 60_000 });
  const regions = useResource<RegionsResponse>("/v1/sun/regions", { every: 30 * 60_000 });
  // Visitor "I see aurora" reports (D-032, unverified). `bump` refetches right
  // after this visitor reports; the last list stays shown while it loads.
  const [sightBump, setSightBump] = useState(0);
  const sightingsRes = useResource<SightingsResponse>(`/v1/sightings?hours=3${sightBump ? `&r=${sightBump}` : ""}`, { every: 60_000 });
  const [sightingCells, setSightingCells] = useState<SightingCell[] | null>(null);
  useEffect(() => {
    if (sightingsRes.data) setSightingCells(sightingsRes.data.cells);
  }, [sightingsRes.data]);
  const q = place ? `lat=${place.lat}&lon=${place.lon}` : null;
  const point = useResource<AuroraPointResponse>(q && `/v1/aurora/point?${q}`, { every: 60_000 });
  const outlook = useResource<OutlookResponse>(q && `/v1/aurora/outlook?${q}`, { every: 10 * 60_000 });
  // Drop a night once its darkness has ended (the outlook is refetched only
  // every 10 min; the 30 s clock moves "tonight" on at dawn) — lib/nights.
  const outlookData = useMemo(
    () => (outlook.data && now ? { ...outlook.data, nights: freshNights(outlook.data.nights, now.getTime()) } : outlook.data),
    [outlook.data, now],
  );

  const cells = useMemo(() => {
    const g = grid.data;
    if (!g?.data || g.status === "down") return null;
    try {
      return decodeGrid(g.data);
    } catch {
      return null; // a misread grid is worse than none
    }
  }, [grid.data]);

  const choose = useCallback((p: SelectedPlace) => {
    setPlace(p);
    save("sr.place", p);
    setGeoMsg(null);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("s-sky")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, []);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGeoMsg("This browser can't share location. Search for your town instead.");
      return;
    }
    setGeoMsg("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Round to whole degrees BEFORE storing or sending anywhere (D-006).
        const lat = roundCoord(pos.coords.latitude);
        const lon = roundCoord(pos.coords.longitude);
        let tz: string | undefined;
        try {
          tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        } catch {
          tz = undefined;
        }
        choose({ lat, lon, label: `Your location (near ${formatLat(lat)} ${formatLon(lon)})`, tz });
      },
      (err) =>
        setGeoMsg(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was denied. Search for your town instead."
            : "Couldn't get your location. Search for your town instead.",
        ),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 30 * 60_000 },
    );
  }, [choose]);

  const data = live.data;

  if (!data) {
    return (
      <div className="app">
        <div className="wrap" style={{ paddingTop: 40 }}>
          <div className="brand" style={{ marginBottom: 24 }}>
            <Logo /> SolarRadar
          </div>
          <div className="unavailable" role="alert">
            <h1 style={{ fontSize: "var(--step-2)", marginBottom: 8 }}>Live data is unavailable right now</h1>
            <p>
              {loadError ?? "The data service didn't respond."} SolarRadar never shows estimated or placeholder values in place
              of real measurements, so there is nothing to display until the connection recovers. This page retries every
              minute.
            </p>
            {process.env.NODE_ENV === "development" && (
              <p className="notice">
                Developer note: the Go data service isn&apos;t answering on port 8080. Start it with <code>make ingest</code> (or{" "}
                <code>make dev</code>).
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Ages are computed HERE from each reading's own timestamp, never taken from
  // the response (a response from the offline cache would keep claiming the
  // age it had when cached) — corrected for this device's clock error.
  const serverNow = now ? now.getTime() - skewMs : 0;
  const windAge = data.solarWind.plasmaTime && now ? Math.max(0, (serverNow - Date.parse(data.solarWind.plasmaTime)) / 1000) : null;
  const snapshotAgeMin = now ? (serverNow - Date.parse(data.generatedAt)) / 60_000 : 0;
  const oldSnapshot = snapshotAgeMin > 10;
  const banner = stormBanner(data, now);

  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopBar theme={theme} setTheme={setTheme} onPlace={choose} onLocate={locate} dataAgeSec={windAge} />
      <Ticker data={data} now={now} stale={oldSnapshot} />

      <main className="wrap" id="main" tabIndex={-1}>
        {(!online || oldSnapshot) && (
          <div className="offline" role="status">
            {!online ? "You're offline. " : "Couldn't refresh. "}
            Showing the last data received, from {formatUTC(data.generatedAt, now ?? undefined)} ({Math.round(snapshotAgeMin)} min ago);
            every value shows its own time. It refreshes automatically when the connection is back.
          </div>
        )}
        {banner && (
          <a className="cme-alert" role="note" href="#s-cme" style={{ marginTop: 16 }}>
            <span className="label" style={{ color: "var(--aurora-high)" }}>
              {banner.kicker}
            </span>
            <strong className="cme-alert-title">{banner.title}</strong>
            <span className="small muted cme-alert-body">{banner.body}</span>
          </a>
        )}

        <section className="section" id="s-sky" aria-label="Your sky" style={{ paddingTop: 20 }}>
          <div className="grid hero">
            <SkyPanel
              place={place}
              point={point.data}
              outlook={outlookData}
              data={data}
              cells={cells}
              theme={theme}
              now={now}
              onLocate={locate}
              onPlace={choose}
              geoMsg={geoMsg}
              setRed={() => setTheme("red")}
              gridMeta={grid.data ? { status: grid.data.status, forecastTime: grid.data.forecastTime } : null}
              sightings={sightingCells}
              onReported={() => setSightBump((b) => b + 1)}
            />
            <div id="s-map">
              <AuroraMap place={place} onPick={choose} theme={theme} now={now} gridResp={grid.data} gridError={grid.error} kpNow={data.kpEstimate.latest?.kp ?? null} sightings={sightingCells} />
            </div>
          </div>
        </section>

        <div style={{ marginTop: 16 }}>
          <NowSpots cells={cells} forecastTime={grid.data?.forecastTime ?? null} onPick={choose} now={now} />
        </div>

        <section className="section" id="s-nights" aria-labelledby="h-nights">
          <SectionHead
            id="h-nights"
            kicker="Planner"
            title={place ? `The next 3 nights in ${place.label.split(",")[0]}` : "The next 3 nights"}
            lede="When to go out: NOAA's 3-hour Kp forecast against the Kp your latitude needs, only while it's actually dark, with clouds and moonlight."
            right={
              place ? (
                <div className="place-line" style={{ marginTop: 0 }}>
                  <CalendarLinks place={place} />
                  <ShareSheet
                    kind="place"
                    {...(() => {
                      const ps = placeShare(place);
                      return { query: ps.query, path: ps.path, name: ps.name, text: `The next 3 aurora nights in ${ps.name}, from NOAA's live forecast:` };
                    })()}
                    defaultFormat="square"
                    label="Share nights"
                  />
                </div>
              ) : undefined
            }
          />
          <NightPlanner outlook={place ? outlookData : null} placeTz={place?.tz} now={now} />
          {place && (
            <div style={{ marginTop: 16 }}>
              <LazyMount minHeight={300}>
                <ClearSkies place={place} onPick={choose} />
              </LazyMount>
            </div>
          )}
          {place && (
            <div style={{ marginTop: 16 }}>
              <LazyMount minHeight={500}>
                <MonthPlanner lat={place.lat} lon={place.lon} label={place.label} />
              </LazyMount>
            </div>
          )}
          {place && outlook.error && !outlook.data && <p className="unavailable">The outlook couldn&apos;t be loaded. Retrying.</p>}
        </section>

        <section className="section" id="s-chain" aria-labelledby="h-chain">
          <SectionHead
            id="h-chain"
            kicker="Why · live chain"
            title="From the Sun to your sky"
            lede="Aurora is the end of a chain: the Sun releases plasma, the solar wind carries it past a monitor 1.5 million km away, and if its magnetic field points south it couples into Earth's. Here is every link, measured now."
            right={<ShareSheet kind="space" path="/#s-chain" name="space-weather" text={spaceCaption(data)} defaultFormat="square" label="Share space weather" />}
          />
          <Chain data={data} regions={regions.data} now={now} />
        </section>

        <section className="section" id="s-sun" aria-labelledby="h-sun">
          <SectionHead
            id="h-sun"
            kicker="Source"
            title="The Sun right now"
            lede="NASA's Solar Dynamics Observatory, refreshed every 15 minutes, with NOAA's numbered sunspot regions and flare odds."
            right={<ShareSheet kind="space" path="/#s-sun" name="space-weather" text={spaceCaption(data)} defaultFormat="square" />}
          />
          <LazyMount minHeight={900}>
            <SunPanel data={data} regions={regions.data} now={now} />
          </LazyMount>
        </section>

        <section className="section" id="s-cme" aria-labelledby="h-cme">
          <SectionHead
            id="h-cme"
            kicker="Incoming"
            title="Coronal mass ejections"
            lede="Billion-ton clouds of plasma that cause the biggest storms. NASA tracks each one; the WSA-Enlil model forecasts if and when it reaches Earth."
            right={<ShareSheet kind="cme" path="/#s-cme" name="cme" text={cmeCaption(data)} label="Share CME countdown" />}
          />
          <LazyMount minHeight={600}>
            <CmeTracker now={now} />
          </LazyMount>
        </section>

        <section className="section" id="s-field" aria-labelledby="h-field">
          <SectionHead
            id="h-field"
            kicker="Instruments"
            title="Solar wind & magnetosphere"
            lede="The raw measurements behind every forecast on this page. Hover or touch a chart for exact values."
            right={<ShareSheet kind="space" path="/#s-field" name="space-weather" text={spaceCaption(data)} defaultFormat="square" />}
          />
          <LazyMount minHeight={1200}>
            <FieldPanel kp={kp.data} now={now} />
          </LazyMount>
        </section>

        <section className="section" id="s-forecast" aria-labelledby="h-forecast">
          <SectionHead
            id="h-forecast"
            kicker="NOAA SWPC"
            title="Official forecast"
            lede="Probabilities and words from the forecasters at NOAA's Space Weather Prediction Center."
            right={<ShareSheet kind="space" path="/#s-forecast" name="space-weather" text={spaceCaption(data)} defaultFormat="square" />}
          />
          <LazyMount minHeight={900}>
            <ForecastPanel data={data} now={now} />
          </LazyMount>
        </section>

        <p className="provenance" style={{ marginTop: 24 }}>
          Page data generated {formatUTC(data.generatedAt, now ?? undefined)}. Every number on this page carries its own timestamp.
        </p>
      </main>
      <StatusFooter attribution={data.attribution} />
    </div>
  );
}

function stormBanner(data: Now, now: Date | null) {
  const t = now?.getTime() ?? 0;
  const kp = data.kpEstimate.latest?.kp ?? 0;
  if (kp >= 5 && data.kpEstimate.status === "fresh") {
    return {
      kicker: "Geomagnetic storm in progress",
      title: `Estimated Kp ${kp.toFixed(1)}: G${Math.min(5, Math.floor(kp) - 4)} storm conditions now`,
      body: "Aurora may be visible much farther from the poles than usual. Check your sky above.",
    };
  }
  const cme = data.cmes.earthDirected.find((c) => c.earthArrival && Date.parse(c.earthArrival) > t);
  const g = (data.scales.days ?? []).filter((d) => d.offset >= 1 && (d.g ?? 0) >= 1);
  if (cme || g.length) {
    const peak = g.reduce((m, d) => ((d.g ?? 0) > (m?.g ?? 0) ? d : m), g[0]);
    return {
      kicker: cme ? "CME heading for Earth" : "NOAA storm watch",
      title: cme
        ? `WSA-Enlil models a CME arrival ${formatUTC(cme.earthArrival!, now ?? undefined)}`
        : `NOAA forecasts G${peak!.g} (${peak!.gText ?? "minor"}) storm conditions ${new Date(peak!.time).toUTCString().slice(0, 11)}`,
      body: cme
        ? "Model arrivals are uncertain by about ±10 hours, and the storm depends on the CME's magnetic orientation. Details in the CME section."
        : "Storms push the aurora toward the equator. The 3-night planner below already includes this forecast.",
    };
  }
  return null;
}

// Captions quote the same live values the cards show.
function spaceCaption(d: Now) {
  const k = d.kpEstimate.latest ?? d.kp.latest;
  const sw = d.solarWind;
  const parts = [k ? `Kp ${k.kp.toFixed(1)} now` : null, sw.bzGsm != null ? `Bz ${sw.bzGsm.toFixed(1)} nT` : null, sw.speed != null ? `solar wind ${Math.round(sw.speed)} km/s` : null].filter(Boolean);
  return `Space weather right now: ${parts.join(", ") || "live NOAA data"}.`;
}

function cmeCaption(d: Now) {
  const c = (d.cmes?.earthDirected ?? []).filter((x) => x.earthArrival && Date.parse(x.earthArrival) > Date.now()).sort((a, b) => Date.parse(a.earthArrival!) - Date.parse(b.earthArrival!))[0];
  return c
    ? `A CME is modeled to reach Earth ${new Date(c.earthArrival!).toUTCString().slice(0, 22)} UTC (±10 h, NASA WSA-Enlil). Countdown:`
    : "No Earth-directed CME is modeled right now. Live CME tracker:";
}
