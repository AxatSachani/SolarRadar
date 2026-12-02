// A readable name for "use my location", worked out on the device: the
// browser's position (already rounded to whole degrees, D-006) is matched to
// our own list of places — nothing is sent anywhere to look it up. Outside
// that list we say so honestly and use the device's time zone as a hint.

import { distanceBearing } from "./sky.ts";

export const NEAR_KM = 150;

export type Named = { name: string; region: string; km: number };

/** Nearest listed place within NEAR_KM, or null. */
export function nearestNamed<T extends { name: string; region: string; lat: number; lon: number }>(lat: number, lon: number, places: T[]): Named | null {
  let best: Named | null = null;
  for (const p of places) {
    const km = distanceBearing(lat, lon, p.lat, p.lon).km;
    if (km <= NEAR_KM && (!best || km < best.km)) best = { name: p.name, region: p.region, km: Math.round(km) };
  }
  return best;
}

/** "Asia/Kolkata" → "Kolkata"; "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function zoneCity(tz: string | undefined | null): string | null {
  if (!tz || !tz.includes("/")) return null;
  const last = tz.split("/").pop()!.replace(/_/g, " ").trim();
  return last && !/^(GMT|UTC|Etc)/i.test(last) ? last : null;
}

/** Label + secondary line for the device's location. */
export function locationNames(lat: number, lon: number, tz: string | undefined, near: Named | null): { label: string; region: string } {
  if (near) return { label: near.km < 25 ? near.name : `Near ${near.name}`, region: near.region };
  const z = zoneCity(tz);
  return { label: "Your location", region: z ? `${z} time zone` : "" };
}
