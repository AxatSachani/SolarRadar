// Tonight hour by hour: joins values already on the page — Sun elevation
// (sunAt, the port of aurora/sun.go), NOAA's 3-hour Kp bin for this place and
// its level, and Open-Meteo's hourly weather. "Best" is a stated rule, not a
// score: highest NOAA level while dark, then fewest clouds, then earliest.
import type { CloudHour, Night, OutlookBin } from "./types";
import { sunAt, skyAt } from "./auroraMap.ts";

export type Hour = {
  time: string;
  sunElev: number;
  sky: "dark" | "twilight" | "bright";
  bin: OutlookBin | null;
  cloud: number | null;
  tempC: number | null;
  feelsC: number | null;
  precipProb: number | null;
  moonUp: boolean | null;
  best?: boolean;
};

const RANK: Record<string, number> = { good: 3, possible: 2, camera: 1, unlikely: 0, daylight: -1 };
const H = 3600_000;

export function tonightHours(nowMs: number, night: Night | null, clouds: CloudHour[], lat: number, lon: number): Hour[] {
  if (!night?.darkStart || !night.darkEnd || night.noDarkness) return [];
  const start = Math.max(Math.floor(nowMs / H) * H, Math.floor(Date.parse(night.darkStart) / H) * H - H);
  const end = Date.parse(night.darkEnd) + H;
  if (start >= end) return [];
  const byHour = new Map(clouds.map((c) => [Math.floor(Date.parse(c.time) / H) * H, c]));
  const out: Hour[] = [];
  for (let t = start; t <= end && out.length < 24; t += H) {
    const mid = new Date(t + H / 2);
    const e = sunAt(mid).elevation(lat, lon);
    const bin = night.bins.find((b) => Date.parse(b.start) <= mid.getTime() && mid.getTime() < Date.parse(b.end)) ?? null;
    const c = byHour.get(t);
    out.push({
      time: new Date(t).toISOString(),
      sunElev: Math.round(e * 10) / 10,
      sky: skyAt(e),
      bin,
      cloud: c?.total ?? null,
      tempC: c?.tempC ?? null,
      feelsC: c?.feelsC ?? null,
      precipProb: c?.precipProb ?? null,
      moonUp: bin?.moon ? bin.moon.altitude > 0 : null,
    });
  }
  let best: Hour | null = null;
  for (const h of out) {
    if (h.sky !== "dark" || !h.bin || (RANK[h.bin.level] ?? 0) < 1) continue;
    if (
      !best ||
      RANK[h.bin.level] > RANK[best.bin!.level] ||
      (RANK[h.bin.level] === RANK[best.bin!.level] && (h.cloud ?? 101) < (best.cloud ?? 101))
    )
      best = h;
  }
  if (best) best.best = true;
  return out;
}
