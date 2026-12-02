// Data for share cards, assembled from OUR API with the same tested rules the
// pages use (decision, hourly, verdict). Nothing here estimates: a missing
// feed yields a null field, and the card says "unavailable" (CLAUDE.md §2).

import { getGrid, getMonth, getNow, getOutlook, getPoint } from "./api";
import { CITIES, citiesBySlug } from "./cities";
import { decide, darkWeather } from "./decision";
import { tonightHours } from "./hourly";
import { freshNights } from "./nights";
import { decodeGrid, CELLS } from "./auroraMap";
import { verdictsFor } from "./verdict";
import { fmtClock, kpThirds, nightName, zoneName } from "./format";
import type { AuroraGridResponse, Now } from "./types";

export type Call = "go" | "maybe" | "stay";
const LEVEL_WORD: Record<string, string> = {
  likely: "Likely now",
  possible: "Possible now",
  low: "Low chance now",
  unlikely: "Unlikely now",
  not_now: "Too bright now",
};
const NIGHT_WORD: Record<string, string> = { good: "Good", possible: "Possible", camera: "Camera only", unlikely: "Unlikely", daylight: "No dark" };

export type PlaceCardData = {
  kind: "place";
  name: string;
  region: string;
  lat: number;
  lon: number;
  path: string; // page to open
  asOf: string; // ISO, newest data time used
  stale: boolean;
  verdict: { level: string; word: string; overhead: number; horizon: number } | null;
  call: { call: Call; title: string; best: string | null } | null;
  zone: string;
  hours: { label: string; kp: number | null; level: string; sky: string; cloud: number | null; best: boolean }[];
  nights: { name: string; level: string; word: string; window: string | null; cloud: number | null }[];
  stats: { label: string; value: string }[];
  dress: string | null;
  grid: AuroraGridResponse | null;
};

/** A place by city slug, or by rounded lat/lon + a user-chosen label. */
export async function placeCard(q: { city?: string | null; lat?: number; lon?: number; label?: string | null }): Promise<PlaceCardData | null> {
  const c = q.city ? citiesBySlug.get(q.city) : undefined;
  if (q.city && !c) return null;
  const lat = Math.round(c?.lat ?? q.lat ?? NaN);
  const lon = Math.round(c?.lon ?? q.lon ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const [point, outlook, grid] = await Promise.all([getPoint(lat, lon), getOutlook(lat, lon), getGrid()]);
  const v = point.ok ? point.data.verdict : null;
  const local = point.ok ? point.data.local : null;
  const nowMs = Date.now();
  // A cached outlook can still lead with the night that just ended (lib/nights).
  const o = outlook.ok ? { ...outlook.data, nights: freshNights(outlook.data.nights, nowMs) } : null;
  const tz = c?.tz ?? o?.timezone ?? "UTC";
  const hourMs = Math.floor(nowMs / 3600_000) * 3600_000;
  const clouds = o?.clouds?.hours ?? [];
  const cloudNow = clouds.find((h) => Math.floor(Date.parse(h.time) / 3600_000) * 3600_000 === hourMs)?.total ?? null;
  const night = o?.nights[0] ?? null;
  const hs = o ? tonightHours(nowMs, night, clouds, lat, lon) : [];
  const best = hs.find((h) => h.best) ?? null;
  const need = local?.kpNeeded ?? o?.kpNeeded ?? null;
  const d = o ? decide(v, night, cloudNow, clouds, need, tz, best) : null;
  const w = night ? darkWeather(clouds, night) : null;
  const name = c?.name ?? (q.label?.trim().slice(0, 40) || `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`);
  const deg = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${Math.abs(Math.round(n))}°`;
  return {
    kind: "place",
    name,
    region: c?.region ?? "",
    lat,
    lon,
    path: c ? `/aurora/${c.slug}` : `/at/${lat}/${lon}${q.label ? `?n=${encodeURIComponent(name)}` : ""}`,
    asOf: v?.forecastTime ?? o?.dataTime ?? new Date(nowMs).toISOString(),
    stale: (point.ok && point.data.status === "stale") || !v,
    verdict: v ? { level: v.level, word: LEVEL_WORD[v.level] ?? v.level, overhead: v.overheadProbability, horizon: v.horizonProbability } : null,
    call: d ? { call: d.call, title: d.title, best: best ? fmtClock(best.time, tz) : null } : null,
    zone: zoneName(tz),
    hours: hs.map((h) => ({
      label: fmtClock(h.time, tz).slice(0, 2),
      kp: h.bin?.kp ?? null,
      level: h.sky === "dark" && h.bin ? h.bin.level : "daylight",
      sky: h.sky,
      cloud: h.cloud,
      best: !!h.best,
    })),
    nights: (o?.nights ?? []).slice(0, 3).map((n) => ({
      name: nightName(n.date, o!.nights[0].date),
      level: n.level,
      word: NIGHT_WORD[n.level] ?? n.level,
      // The night's strongest-Kp block (≠ the hour strip's "best hour", which
      // also weighs clouds) — labelled so the two can't be confused.
      window: n.best && n.best.level !== "daylight" ? `peak Kp ${fmtClock(n.best.start, tz)}–${fmtClock(n.best.end, tz)}` : null,
      cloud: o?.clouds?.nights[n.date] ?? null,
    })),
    stats: [
      { label: "Kp needed", value: need == null ? "—" : local && !local.reachable ? ">9" : kpThirds(need) },
      { label: "Max Kp tonight", value: night && night.maxKp > 0 ? kpThirds(night.maxKp) : "—" },
      { label: "Cloud (dark)", value: w ? `${w.meanCloud}%` : "—" },
      { label: "Moon", value: local ? `${Math.round(local.moon.illumination * 100)}%` : "—" },
    ],
    dress: w?.minTemp != null ? `${deg(w.minTemp)}C${w.minFeels != null && w.minFeels < w.minTemp - 2 ? ` · feels ${deg(w.minFeels)}C` : ""}` : null,
    grid: grid.ok ? grid.data : null,
  };
}

export type SpaceCardData = {
  kind: "space";
  asOf: string;
  kp: { value: number; kind: string; time: string } | null;
  gScale: string | null;
  stats: { label: string; value: string; note: string }[];
  headline: string;
  cme: { arrival: string; hoursAway: number } | null;
  stale: boolean;
  grid: AuroraGridResponse | null;
};

function gWord(kp: number) {
  if (kp >= 9) return "G5 extreme storm";
  if (kp >= 8) return "G4 severe storm";
  if (kp >= 7) return "G3 strong storm";
  if (kp >= 6) return "G2 moderate storm";
  if (kp >= 5) return "G1 minor storm";
  if (kp >= 4) return "Active";
  return "Quiet";
}

function nextCme(n: Now, nowMs: number) {
  return (
    (n.cmes?.earthDirected ?? [])
      .filter((c) => c.earthArrival && Date.parse(c.earthArrival) > nowMs - 6 * 3600_000)
      .sort((a, b) => Date.parse(a.earthArrival!) - Date.parse(b.earthArrival!))[0] ?? null
  );
}

export async function spaceCard(): Promise<SpaceCardData | null> {
  const [now, grid] = await Promise.all([getNow(), getGrid()]);
  if (!now.ok) return null;
  const n = now.data;
  const nowMs = Date.now();
  const k = n.kpEstimate.latest ?? n.kp.latest;
  const sw = n.solarWind;
  const c = nextCme(n, nowMs);
  const fmt = (x: number | null, d = 0) => (x == null ? "—" : `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`);
  const kpv = k?.kp ?? null;
  return {
    kind: "space",
    asOf: n.generatedAt,
    kp: k ? { value: k.kp, kind: k.kind, time: k.time } : null,
    gScale: kpv != null ? gWord(kpv) : null,
    stats: [
      {
        label: "Bz",
        value: `${fmt(sw.bzGsm, 1)} nT`,
        note: sw.bzGsm == null ? "unavailable" : sw.bzGsm < -5 ? "strongly south" : sw.bzGsm < 0 ? "south" : "north",
      },
      {
        label: "Solar wind",
        value: `${fmt(sw.speed)} km/s`,
        note: sw.speed == null ? "unavailable" : sw.speed > 600 ? "fast" : sw.speed > 450 ? "elevated" : "slow",
      },
      { label: "Density", value: `${fmt(sw.density, 1)} p/cm³`, note: "at L1" },
      { label: "Aurora power", value: `${fmt(n.hemiPower?.north ?? null)} GW`, note: "north" },
    ],
    headline:
      kpv != null && kpv >= 5
        ? `Geomagnetic storm in progress`
        : c
          ? `A CME is heading for Earth`
          : sw.bzGsm != null && sw.bzGsm < -5
            ? `Bz is strongly south`
            : `Space weather right now`,
    cme: c ? { arrival: c.earthArrival!, hoursAway: Math.round((Date.parse(c.earthArrival!) - nowMs) / 3600_000) } : null,
    stale: sw.plasma.status !== "fresh" || n.kpEstimate.status !== "fresh",
    grid: grid.ok ? grid.data : null,
  };
}

export type CmeCardData = {
  kind: "cme";
  asOf: string;
  cme: {
    arrival: string;
    hoursAway: number;
    launched: string;
    speed: number | null;
    glancing: boolean;
    kpRange: [number, number] | null;
  } | null;
  grid: AuroraGridResponse | null;
};

export async function cmeCard(): Promise<CmeCardData | null> {
  const [now, grid] = await Promise.all([getNow(), getGrid()]);
  if (!now.ok) return null;
  const nowMs = Date.now();
  const c = nextCme(now.data, nowMs);
  return {
    kind: "cme",
    asOf: now.data.cmes?.dataTime ?? now.data.generatedAt,
    cme: c
      ? {
          arrival: c.earthArrival!,
          hoursAway: Math.round((Date.parse(c.earthArrival!) - nowMs) / 3600_000),
          launched: c.start,
          speed: c.speed,
          glancing: c.earthGlancing,
          kpRange: c.kpRange?.length ? [Math.min(...c.kpRange), Math.max(...c.kpRange)] : null,
        }
      : null,
    grid: grid.ok ? grid.data : null,
  };
}

export type NowCardData = {
  kind: "now";
  asOf: string;
  spots: { name: string; region: string; level: string; overhead: number; lat: number; lon: number; slug: string }[];
  total: number;
  grid: AuroraGridResponse | null;
};

export async function nowCard(limit = 8): Promise<NowCardData | null> {
  const grid = await getGrid();
  if (!grid.ok || !grid.data.data || grid.data.status === "down" || !grid.data.forecastTime) return null;
  let cells: Uint8Array;
  try {
    cells = decodeGrid(grid.data.data);
  } catch {
    return null;
  }
  if (cells.length !== CELLS) return null;
  const order: Record<string, number> = { likely: 0, possible: 1, low: 2 };
  const v = verdictsFor(cells, CITIES, new Date(grid.data.forecastTime))
    .filter((x) => x.level in order)
    .sort((a, b) => order[a.level] - order[b.level] || b.overhead - a.overhead);
  return {
    kind: "now",
    asOf: grid.data.forecastTime,
    spots: v.slice(0, limit).map((x) => ({
      name: x.place.name,
      region: x.place.region,
      level: x.level,
      overhead: x.overhead,
      lat: x.place.lat,
      lon: x.place.lon,
      slug: x.place.slug,
    })),
    total: v.length,
    grid: grid.data,
  };
}

export type MonthCardData = {
  kind: "month";
  name: string;
  region: string;
  issued: string | null;
  stale: boolean;
  days: { date: string; label: string; maxKp: number; level: string; moon: number; top: number | null }[];
  top: { label: string; maxKp: number; level: string; moon: number; darkHours: number }[];
};

/** Best nights in the next ~4 weeks (same rule as components/MonthPlanner:
 *  score > 0.15, highest first). */
export async function monthCard(q: { city?: string | null; lat?: number; lon?: number; label?: string | null }): Promise<MonthCardData | null> {
  const c = q.city ? citiesBySlug.get(q.city) : undefined;
  if (q.city && !c) return null;
  const lat = Math.round(c?.lat ?? q.lat ?? NaN);
  const lon = Math.round(c?.lon ?? q.lon ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const m = await getMonth(lat, lon);
  if (!m.ok || !m.data.nights.length) return null;
  const top = [...m.data.nights]
    .filter((n) => n.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const rank = new Map(top.map((n, i) => [n.date, i + 1]));
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toUTCString().slice(0, 11).replace(",", "");
  return {
    kind: "month",
    name: c?.name ?? (q.label?.trim().slice(0, 40) || `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`),
    region: c?.region ?? "",
    issued: m.data.issued,
    stale: m.data.status !== "fresh",
    days: m.data.nights.map((n) => ({
      date: n.date,
      label: n.date.slice(8),
      maxKp: n.maxKp,
      level: n.level,
      moon: n.moonIllumination,
      top: rank.get(n.date) ?? null,
    })),
    top: top.map((n) => ({ label: day(n.date), maxKp: n.maxKp, level: n.level, moon: n.moonIllumination, darkHours: n.darkHours })),
  };
}
