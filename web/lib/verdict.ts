// Final verdict level from model activity + sky darkness: a port of the end of
// ingest/internal/aurora/verdict.go Evaluate (SPEC step 5). Keep in sync.
import { activityAt, skyAt, sunAt } from "./auroraMap.ts";

export type Level = "likely" | "possible" | "low" | "unlikely" | "not_now";

export function finalLevel(activity: "likely" | "possible" | "low" | "unlikely", sky: "dark" | "twilight" | "bright"): Level {
  if (sky === "bright" && activity !== "unlikely") return "not_now";
  if (sky === "twilight" && activity === "low") return "unlikely";
  return activity;
}

/** Verdict for many places at once from one grid (same math as the API). */
export function verdictsFor<T extends { lat: number; lon: number }>(grid: Uint8Array, places: T[], at: Date) {
  const sun = sunAt(at);
  return places.map((p) => {
    const lat = Math.round(p.lat);
    const lon = Math.round(p.lon);
    const a = activityAt(grid, lat, lon);
    const sky = skyAt(sun.elevation(lat, lon));
    return { place: p, ...a, sky, level: finalLevel(a.activity, sky) };
  });
}
