// Geometry for the "view toward the pole" panorama. Pure; unit-tested.
//
// Aurora is light emitted ~100–250 km up (green oxygen low, red oxygen high).
// From a distance d along the ground it appears at the elevation given by
// spherical-Earth geometry — so a curtain 1,000 km away sits ~2–9° above the
// horizon and one beyond ~1,750 km is below it. We place each OVATION cell's
// curtain exactly there; nothing is drawn that the model doesn't contain.

import { probAt } from "./auroraMap.ts";

export const EARTH_RADIUS_KM = 6371;
export const AURORA_BOTTOM_KM = 100;
export const AURORA_TOP_KM = 250;

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance (km) and initial bearing (deg from north) a → b. */
export function distanceBearing(lat1: number, lon1: number, lat2: number, lon2: number) {
  const p1 = rad(lat1);
  const p2 = rad(lat2);
  const dl = rad(lon2 - lon1);
  const c = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl);
  const theta = Math.acos(Math.max(-1, Math.min(1, c)));
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return { km: theta * EARTH_RADIUS_KM, bearing: (deg(Math.atan2(y, x)) + 360) % 360 };
}

/** Elevation (deg) at which a point at altitude h km, d km away, appears. */
export function apparentElevation(hKm: number, dKm: number): number {
  const theta = dKm / EARTH_RADIUS_KM;
  return deg(Math.atan2(Math.cos(theta) - EARTH_RADIUS_KM / (EARTH_RADIUS_KM + hKm), Math.sin(theta)));
}

export interface Curtain {
  azimuth: number; // deg from north
  low: number; // elevation of the 100 km base
  high: number; // elevation of the 250 km top
  prob: number;
  km: number;
}

/** Every OVATION cell (≥ minProb) whose curtain top would be above the
 *  observer's horizon, as azimuth/elevation spans. */
export function visibleCurtains(grid: Uint8Array, lat: number, lon: number, minProb = 3): Curtain[] {
  const out: Curtain[] = [];
  // Curtain tops vanish below the horizon at ~1,760 km (~16° of latitude).
  for (let la = Math.max(-90, Math.floor(lat) - 17); la <= Math.min(90, Math.ceil(lat) + 17); la++) {
    const cosLat = Math.max(0.05, Math.cos(rad(la)));
    const dLon = Math.min(180, Math.ceil(17 / cosLat));
    for (let dl = -dLon; dl <= dLon; dl++) {
      const lo = Math.round(lon) + dl;
      const p = probAt(grid, lo, la);
      if (p < minProb) continue;
      const { km, bearing } = distanceBearing(lat, lon, la, lo);
      const high = apparentElevation(AURORA_TOP_KM, km);
      if (high <= 0) continue;
      out.push({ azimuth: bearing, low: Math.max(0, apparentElevation(AURORA_BOTTOM_KM, km)), high, prob: p, km });
    }
  }
  return out;
}

/** Signed azimuth difference a − b in (−180, 180]. */
export function azDiff(a: number, b: number): number {
  const d = ((((a - b) % 360) + 540) % 360) - 180;
  return d === -180 ? 180 : d;
}

/** Sky gradient stops (zenith → horizon) for a solar elevation, as CSS colors.
 *  Night/astronomical/nautical/civil twilight follow the standard −18/−12/−6/0°
 *  bands; colors approximate photographs of each phase. */
export function skyStops(sunElev: number): [string, string, string] {
  if (sunElev >= 0) return ["#2f5f9e", "#5d8cc7", "#a9c6e6"];
  if (sunElev >= -6) return ["#1d2f57", "#3f4f86", "#c98a62"];
  if (sunElev >= -12) return ["#0b1430", "#17244a", "#3f3a5c"];
  if (sunElev >= -18) return ["#060b1d", "#0c1530", "#1b2440"];
  return ["#03050c", "#060a18", "#0d1426"];
}

/** Fraction of the Moon's disc lit → cos of the phase angle, for drawing. */
export function terminatorScale(illumination: number): number {
  return 2 * illumination - 1; // −1 new … 0 quarter … +1 full
}

// ---------- volumetric rendering (ray casting through the auroral layer) ----------

/** Where a line of sight at elevation `elevDeg` reaches altitude hKm: the
 *  ground distance (km) below that point. Spherical Earth, no refraction. */
export function groundDistanceAt(elevDeg: number, hKm: number): number {
  const e = rad(elevDeg);
  const ratio = (EARTH_RADIUS_KM * Math.cos(e)) / (EARTH_RADIUS_KM + hKm);
  return (Math.acos(Math.min(1, ratio)) - e) * EARTH_RADIUS_KM;
}

/** Point reached travelling dKm from (lat, lon) along bearing (deg). */
export function destination(lat: number, lon: number, bearing: number, dKm: number): [number, number] {
  const d = dKm / EARTH_RADIUS_KM;
  const p1 = rad(lat);
  const b = rad(bearing);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = rad(lon) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [deg(p2), ((deg(l2) + 540) % 360) - 180];
}

// Emission altitudes sampled along each ray, with relative weights for the
// green (557.7 nm, peak ~110–120 km) and red (630 nm, ~200–250 km) oxygen
// lines. Weights are typical auroral volume-emission shapes.
const SAMPLES = [100, 110, 120, 135, 155, 180, 210, 240];
const GREEN_W = SAMPLES.map((h) => Math.exp(-(((h - 115) / 22) ** 2)));
const RED_W = SAMPLES.map((h) => 0.35 * Math.exp(-(((h - 220) / 40) ** 2)));

const GREEN_SUM = GREEN_W.reduce((a, b) => a + b, 0);
const RED_SUM = RED_W.reduce((a, b) => a + b, 0);

/** Modeled aurora as seen from (lat, lon): for each of cols×rows directions
 *  (azimuth centred on `facing`, elevation 0…maxElev), march through the
 *  emission layer and take the emission-weighted MEAN OVATION probability
 *  (0…1) along the ray, times a gentle horizon-brightening factor (≤ 2,
 *  from the longer slant path). Returns [green, red] per pixel, row 0 = top.
 *  A uniform 10% field therefore stays ~0.1 — it never adds up to "bright". */
export function renderAurora(
  grid: Uint8Array,
  lat: number,
  lon: number,
  facing: number,
  fovDeg: number,
  maxElev: number,
  cols: number,
  rows: number,
): Float32Array {
  const out = new Float32Array(cols * rows * 2);
  for (let r = 0; r < rows; r++) {
    const elev = maxElev * (1 - (r + 0.5) / rows);
    const ds = SAMPLES.map((h) => groundDistanceAt(elev, h));
    // Slant path through the layer grows toward the horizon (van Rhijn);
    // applied as a capped square-root so it shapes, not inflates, the glow.
    const slant = Math.min(2, Math.sqrt(1 / Math.max(0.17, Math.sin(rad(elev + 4)))));
    for (let c = 0; c < cols; c++) {
      const az = facing - fovDeg / 2 + (fovDeg * (c + 0.5)) / cols;
      let g = 0;
      let red = 0;
      for (let k = 0; k < SAMPLES.length; k++) {
        const [la, lo] = destination(lat, lon, az, ds[k]);
        const p = probAt(grid, Math.round(lo), Math.round(la));
        if (p === 0) continue;
        g += p * GREEN_W[k];
        red += p * RED_W[k];
      }
      const i = (r * cols + c) * 2;
      out[i] = (g / GREEN_SUM / 100) * slant;
      out[i + 1] = (red / RED_SUM / 100) * slant;
    }
  }
  return out;
}

const COMPASS16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/** Nearest 1° OVATION cell with probability ≥ minProb, by great-circle
 *  distance from (lat, lon); null if none in the hemisphere's grid. */
export function nearestAurora(grid: Uint8Array, lat: number, lon: number, minProb: number) {
  let best: { km: number; bearing: number; lat: number; lon: number; prob: number } | null = null;
  for (let lo = 0; lo < 360; lo++) {
    for (let la = -90; la <= 90; la++) {
      const p = probAt(grid, lo, la);
      if (p < minProb) continue;
      const { km, bearing } = distanceBearing(lat, lon, la, lo > 180 ? lo - 360 : lo);
      if (!best || km < best.km) best = { km, bearing, lat: la, lon: lo > 180 ? lo - 360 : lo, prob: p };
    }
  }
  return best && { ...best, compass: COMPASS16[Math.round(best.bearing / 22.5) % 16] };
}
