// Pure math for the aurora map. No React, no DOM — unit-tested in
// auroraMap.test.ts against golden values produced by the Go verdict code.
//
// Everything here either reads the OVATION grid as-is (one value per 1° cell,
// never interpolated) or is deterministic astronomy. The view line reuses the
// exact verdict thresholds from ingest/internal/aurora (SPEC.md, D-005) so the
// map can never disagree with the headline verdict.

export const LONS = 360;
export const LATS = 181;
export const CELLS = LONS * LATS;

// ---- mirror of ingest/internal/aurora/verdict.go thresholds (keep in sync) ----
export const OVERHEAD_LIKELY = 50;
export const OVERHEAD_POSSIBLE = 20;
export const HORIZON_POSSIBLE = 30;
export const OVERHEAD_LOW = 5;
export const HORIZON_LOW = 10;
export const HORIZON_REACH_DEG = 5;
export const HORIZON_LON_DEG = 2;

export type Hemisphere = "north" | "south";
export type Activity = "likely" | "possible" | "low" | "unlikely";

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const mod = (a: number, b: number) => ((a % b) + b) % b;

/** Longitude normalized to -180 ≤ lon < 180. */
export const normLon = (lon: number) => mod(lon + 180, 360) - 180;

/** Decodes /v1/aurora/grid `data`. Throws on any size mismatch: a misread grid
 *  would put the aurora in the wrong place, which is worse than no map. */
export function decodeGrid(b64: string): Uint8Array {
  const bin = atob(b64);
  if (bin.length !== CELLS) throw new Error(`aurora grid has ${bin.length} cells, expected ${CELLS}`);
  const out = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Probability (0–100) for an integer cell. Same layout and wrap as Go's Ovation.At. */
export function probAt(grid: Uint8Array, lon: number, lat: number): number {
  if (lat < -90 || lat > 90) return 0;
  return grid[mod(lon, 360) * LATS + (lat + 90)];
}

/** Activity for a whole-degree location, ignoring daylight — a line-for-line
 *  port of the first half of aurora.Evaluate. */
export function activityAt(grid: Uint8Array, lat: number, lon: number) {
  const dir = lat < 0 ? -1 : 1;
  const overhead = probAt(grid, lon, lat);
  let horizon = 0;
  for (let dLat = 1; dLat <= HORIZON_REACH_DEG; dLat++) {
    const la = lat + dir * dLat;
    if (la > 90 || la < -90) break;
    for (let dLon = -HORIZON_LON_DEG; dLon <= HORIZON_LON_DEG; dLon++) {
      horizon = Math.max(horizon, probAt(grid, lon + dLon, la));
    }
  }
  let activity: Activity;
  if (overhead >= OVERHEAD_LIKELY) activity = "likely";
  else if (overhead >= OVERHEAD_POSSIBLE) activity = "possible";
  else if (horizon >= HORIZON_POSSIBLE) activity = "possible";
  else if (horizon >= HORIZON_LOW) activity = "low";
  else if (overhead >= OVERHEAD_LOW) activity = "low";
  else activity = "unlikely";
  return { overhead, horizon, activity };
}

/** For each longitude (-180..179), the most equatorward whole-degree latitude at
 *  which the verdict reaches at least "low" (if the sky were dark), or null.
 *  Searched from 20° poleward; aurora equatorward of 20° is not a thing the
 *  OVATION model produces. */
export function viewLine(grid: Uint8Array, hemisphere: Hemisphere): { lon: number; lat: number | null }[] {
  const dir = hemisphere === "north" ? 1 : -1;
  const out: { lon: number; lat: number | null }[] = [];
  for (let lon = -180; lon < 180; lon++) {
    let found: number | null = null;
    for (let a = 20; a <= 90; a++) {
      if (activityAt(grid, dir * a, lon).activity !== "unlikely") {
        found = dir * a;
        break;
      }
    }
    out.push({ lon, lat: found });
  }
  return out;
}

// ---- Sun position: port of ingest/internal/aurora/sun.go (keep in sync) ----

/** Returns a fast elevation function for a fixed instant (per-pixel use). */
export function sunAt(t: Date) {
  const n = t.getTime() / 86400e3 + 2440587.5 - 2451545.0;
  const L = mod(280.46 + 0.9856474 * n, 360);
  const g = rad(mod(357.528 + 0.9856003 * n, 360));
  const lambda = rad(L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const eps = rad(23.439 - 0.0000004 * n);
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmstDeg = mod(18.697374558 + 24.06570982441908 * n, 24) * 15;
  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);
  /** Longitude (deg, -180..180) where the Sun is due south/north at noon. */
  const subsolarLon = normLon(deg(ra) - gmstDeg);
  const elevation = (lat: number, lon: number) => {
    const ha = rad(gmstDeg + lon) - ra;
    const phi = rad(lat);
    return deg(Math.asin(Math.sin(phi) * sinDec + Math.cos(phi) * cosDec * Math.cos(ha)));
  };
  return { elevation, subsolarLon, declination: deg(dec) };
}

/** Same thresholds as aurora.SkyAt. */
export function skyAt(elev: number): "dark" | "twilight" | "bright" {
  return elev < -12 ? "dark" : elev < -6 ? "twilight" : "bright";
}

// ---- Polar azimuthal-equidistant projection ----
// Seen from above the pole, rotated so `rotation` longitude points DOWN: if
// you stand at the bottom of the map and face the pole, east is on your right
// in the north and on your left in the south — matching the real sky.

export interface Projection {
  hemisphere: Hemisphere;
  rotation: number; // longitude at the bottom of the disc
  edgeLat: number; // |latitude| of the disc edge, e.g. 30
  cx: number;
  cy: number;
  radius: number;
}

export function project(p: Projection, lon: number, lat: number): [number, number] {
  const north = p.hemisphere === "north";
  const fromPole = north ? 90 - lat : 90 + lat;
  const r = (fromPole / (90 - p.edgeLat)) * p.radius;
  const th = rad(lon - p.rotation);
  const sx = north ? 1 : -1;
  return [p.cx + sx * r * Math.sin(th), p.cy + r * Math.cos(th)];
}

/** Inverse of project; null outside the disc. */
export function unproject(p: Projection, x: number, y: number): { lat: number; lon: number } | null {
  const dx = x - p.cx;
  const dy = y - p.cy;
  const r = Math.hypot(dx, dy);
  if (r > p.radius) return null;
  const fromPole = (r / p.radius) * (90 - p.edgeLat);
  const north = p.hemisphere === "north";
  const th = Math.atan2(north ? dx : -dx, dy);
  return { lat: north ? 90 - fromPole : fromPole - 90, lon: normLon(p.rotation + deg(th)) };
}

// ---- Probability bands (legend == verdict thresholds, never color alone) ----

export const BANDS = [
  { min: OVERHEAD_LIKELY, label: "50%+", meaning: "likely overhead" },
  { min: OVERHEAD_POSSIBLE, label: "20–49%", meaning: "possible overhead" },
  { min: HORIZON_LOW, label: "10–19%", meaning: "visible low on the horizon from ~550 km away" },
  { min: OVERHEAD_LOW, label: "5–9%", meaning: "faint; cameras may catch it" },
] as const;

/** Band index for a probability, or -1 below the lowest band. */
export function bandOf(p: number): number {
  return BANDS.findIndex((b) => p >= b.min);
}

/** Peak cell in a hemisphere (first max wins; ties are irrelevant for display). */
export function peakCell(grid: Uint8Array, hemisphere: Hemisphere) {
  let best = { prob: 0, lat: 0, lon: 0 };
  const [lo, hi] = hemisphere === "north" ? [1, 90] : [-90, -1];
  for (let lon = 0; lon < LONS; lon++) {
    for (let lat = lo; lat <= hi; lat++) {
      const p = probAt(grid, lon, lat);
      if (p > best.prob) best = { prob: p, lat, lon: normLon(lon) };
    }
  }
  return best;
}

// ---- Orthographic (globe) projection, for the "view from space" mode ----

export interface Globe {
  lat0: number; // view centre
  lon0: number;
  cx: number;
  cy: number;
  radius: number;
}

/** Forward: lon/lat → screen, or null on the far side of the globe. */
export function globeProject(g: Globe, lon: number, lat: number): [number, number] | null {
  const r = Math.PI / 180;
  const p = lat * r;
  const p0 = g.lat0 * r;
  const dl = (lon - g.lon0) * r;
  const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(dl);
  if (cosc < 0) return null;
  const x = Math.cos(p) * Math.sin(dl);
  const y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(dl);
  return [g.cx + x * g.radius, g.cy - y * g.radius];
}

/** Inverse: screen → lon/lat, or null outside the disc. */
export function globeUnproject(g: Globe, sx: number, sy: number): { lat: number; lon: number } | null {
  const x = (sx - g.cx) / g.radius;
  const y = -(sy - g.cy) / g.radius;
  const rho = Math.hypot(x, y);
  if (rho > 1) return null;
  const r = Math.PI / 180;
  const p0 = g.lat0 * r;
  if (rho < 1e-12) return { lat: g.lat0, lon: normLon(g.lon0) };
  const c = Math.asin(rho);
  const lat = Math.asin(Math.cos(c) * Math.sin(p0) + (y * Math.sin(c) * Math.cos(p0)) / rho) / r;
  const lon = g.lon0 + Math.atan2(x * Math.sin(c), rho * Math.cos(p0) * Math.cos(c) - y * Math.sin(p0) * Math.sin(c)) / r;
  return { lat, lon: normLon(lon) };
}
