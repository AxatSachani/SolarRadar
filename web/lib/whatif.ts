// "What if Kp were …?" — the rule of thumb the app already uses for "Kp
// needed here" (lib/geomag): aurora can be seen where |magnetic latitude| ≥
// 66.5° − 2·Kp. A teaching tool, labelled hypothetical; not a forecast.
import { geomagneticLatitude, kpNeeded, OVAL_EDGE_AT_KP0, OVAL_EDGE_PER_KP } from "./geomag.ts";

export const edgeFor = (kp: number) => OVAL_EDGE_AT_KP0 - OVAL_EDGE_PER_KP * kp;

/** Geographic latitude, per longitude, where |Λ| = edgeFor(kp) — scanning
 *  from the pole toward the equator in the given hemisphere. */
export function kpLine(kp: number, hemi: "north" | "south", stepLon = 2): { lon: number; lat: number }[] {
  const target = edgeFor(kp);
  const dir = hemi === "north" ? 1 : -1;
  const out: { lon: number; lat: number }[] = [];
  for (let lon = -180; lon < 180; lon += stepLon) {
    let found: number | null = null;
    for (let a = 89.5; a >= 0; a -= 0.25) {
      if (dir * geomagneticLatitude(dir * a, lon) <= target) {
        found = dir * a;
        break;
      }
    }
    if (found != null) out.push({ lon, lat: found });
  }
  return out;
}

/** Places that would be in range at this Kp, most equatorward first. */
export function reachedAt<T extends { lat: number; lon: number }>(kp: number, places: T[]): T[] {
  return places
    .map((p) => ({ p, need: kpNeeded(geomagneticLatitude(p.lat, p.lon)) }))
    .filter((x) => x.need.reachable && x.need.kp <= kp + 1e-9)
    .sort((a, b) => Math.abs(a.p.lat) - Math.abs(b.p.lat))
    .map((x) => x.p);
}
