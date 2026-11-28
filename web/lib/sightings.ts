// Visitor "I see aurora" reports (D-032): labels and the "near you" summary.
// Unverified by design; every UI that shows them says so.
import type { SightingCell, SightingIntensity } from "./types";
import { distanceBearing } from "./sky.ts";

export const INTENSITY: Record<SightingIntensity, { label: string; hint: string; rank: number }> = {
  camera: { label: "Camera only", hint: "only my phone or camera shows it", rank: 1 },
  faint: { label: "Faint glow", hint: "a grey-green glow I can see", rank: 2 },
  visible: { label: "Clearly visible", hint: "colour, arcs or rays", rank: 3 },
  strong: { label: "Strong & moving", hint: "bright, dancing, maybe overhead", rank: 4 },
};
export const INTENSITIES = Object.keys(INTENSITY) as SightingIntensity[];

export type NearSummary = { count: number; cells: number; strongest: SightingIntensity | null; latest: string | null; nearestKm: number | null };

/** Reports within `km` of a point and newer than `withinMs`. */
export function nearSummary(cells: SightingCell[], lat: number, lon: number, km: number, withinMs: number, nowMs: number): NearSummary {
  const s: NearSummary = { count: 0, cells: 0, strongest: null, latest: null, nearestKm: null };
  for (const c of cells) {
    if (nowMs - Date.parse(c.latest) > withinMs) continue;
    const d = distanceBearing(lat, lon, c.lat, c.lon).km;
    if (d > km) continue;
    s.count += c.count;
    s.cells++;
    if (!s.strongest || INTENSITY[c.strongest].rank > INTENSITY[s.strongest].rank) s.strongest = c.strongest;
    if (!s.latest || Date.parse(c.latest) > Date.parse(s.latest)) s.latest = c.latest;
    if (s.nearestKm == null || d < s.nearestKm) s.nearestKm = Math.round(d);
  }
  return s;
}
