// "Where to look": the direction of the nearest modeled aurora (OVATION cell,
// the same one behind "Nearest aurora now"), or — when there is none — the
// geomagnetic pole, where aurora appears first. Plus whether its top (250 km
// up) clears your horizon. Geometry only; no new estimate.
import { apparentElevation, distanceBearing } from "./sky.ts";

const C16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
export const compass16 = (b: number) => C16[Math.round((((b % 360) + 360) % 360) / 22.5) % 16];

// Dipole pole used across the app (aurora/geomag.go, lib/geomag.ts).
const POLE_N = { lat: 80.8, lon: -72.7 };
const POLE_S = { lat: -80.8, lon: 107.3 };
const TOP_KM = 250; // upper edge of the emission layer

export type LookTarget = {
  kind: "aurora" | "pole";
  bearing: number; // degrees from true north, clockwise
  compass: string;
  km: number | null;
  /** Elevation of the aurora's upper edge; < 0 = below your horizon. */
  topElev: number | null;
};

export function lookTarget(near: { km: number; bearing: number } | null, lat: number, lon: number): LookTarget {
  if (near) {
    return {
      kind: "aurora",
      bearing: Math.round(near.bearing),
      compass: near.km < 60 ? "overhead" : compass16(near.bearing),
      km: Math.round(near.km),
      topElev: near.km < 60 ? 90 : Math.round(apparentElevation(TOP_KM, near.km) * 10) / 10,
    };
  }
  const pole = lat >= 0 ? POLE_N : POLE_S;
  const { bearing } = distanceBearing(lat, lon, pole.lat, pole.lon);
  return { kind: "pole", bearing: Math.round(bearing), compass: compass16(bearing), km: null, topElev: null };
}

/** Signed smallest angle a→b in degrees (−180..180]. */
export const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;
