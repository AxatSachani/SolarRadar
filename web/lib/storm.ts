// Storm Live: when the dashboard switches into storm mode and what it says.
// Everything here is read from measured or officially forecast values (Kp
// estimate, NASA WSA-Enlil CME arrival, NOAA G-scale forecast, Kyoto Dst,
// OVATION) — nothing is invented to fill a gap; missing inputs return null.

import type { CME, Now } from "./types.ts";
import { activityAt, skyAt, sunAt, type Hemisphere } from "./auroraMap.ts";

/** NOAA's stated WSA-Enlil arrival uncertainty. */
export const CME_WINDOW_MS = 10 * 3600_000;
/** How far ahead an Earth arrival puts the dashboard on storm watch. */
export const CME_LOOKAHEAD_MS = 72 * 3600_000;

export type StormMode = "storm" | "incoming";

export interface StormState {
  mode: StormMode;
  /** G level from the current Kp estimate (0 = below storm level). */
  gNow: number;
  kp: number | null;
  kpTime: string | null;
  /** Next modeled Earth arrival (or one whose ±10 h window is still open). */
  cme: CME | null;
  /** Strongest NOAA G forecast for the coming days. */
  watch: { g: number; text: string | null; time: string } | null;
  /** Shown on request (?storm=preview) although nothing triggers it. */
  preview: boolean;
}

/** A modeled arrival only counts as a storm signal if Enlil's own Kp estimate
 *  reaches storm level (or it gives none): a glancing Kp 2–4 hit is not one. */
export const cmeStormy = (c: CME) => !c.kpRange?.length || Math.max(...c.kpRange) >= 5;

export const gFromKp = (kp: number) => (kp >= 5 ? Math.min(5, Math.floor(kp) - 4) : 0);

export function stormState(d: Pick<Now, "kpEstimate" | "cmes" | "scales">, t: number, preview = false): StormState | null {
  const k = d.kpEstimate.status === "fresh" ? d.kpEstimate.latest : null;
  const gNow = k ? gFromKp(k.kp) : 0;
  const cme =
    (d.cmes?.earthDirected ?? [])
      .filter((c) => c.earthArrival && cmeStormy(c) && Date.parse(c.earthArrival) > t - CME_WINDOW_MS && Date.parse(c.earthArrival) < t + CME_LOOKAHEAD_MS)
      .sort((a, b) => Date.parse(a.earthArrival!) - Date.parse(b.earthArrival!))[0] ?? null;
  const days = (d.scales?.days ?? []).filter((x) => x.offset >= 1 && (x.g ?? 0) >= 1);
  const top = days.reduce<(typeof days)[number] | null>((m, x) => ((x.g ?? 0) > (m?.g ?? 0) ? x : m), null);
  const watch = top ? { g: top.g!, text: top.gText ?? null, time: top.time } : null;
  const active = gNow >= 1 || !!cme || !!watch;
  if (!active && !preview) return null;
  return { mode: gNow >= 1 ? "storm" : "incoming", gNow, kp: k?.kp ?? null, kpTime: k?.time ?? null, cme, watch, preview: !active };
}

/** Countdown to a modeled arrival with its ±10 h window. */
export function arrivalClock(arrival: string, t: number) {
  const a = Date.parse(arrival);
  const dt = a - t;
  const abs = Math.abs(dt);
  const h = Math.floor(abs / 3600_000);
  const m = Math.floor((abs % 3600_000) / 60_000);
  return {
    past: dt <= 0,
    inWindow: abs <= CME_WINDOW_MS,
    h,
    m,
    text: `${h} h ${String(m).padStart(2, "0")} min`,
    from: new Date(a - CME_WINDOW_MS).toISOString(),
    to: new Date(a + CME_WINDOW_MS).toISOString(),
  };
}

/** Plain reading of Bz (GSM): south is what lets the energy in. */
export function bzRead(bz: number | null): { word: string; tone: "good" | "mid" | "bad" } | null {
  if (bz == null || !Number.isFinite(bz)) return null;
  if (bz <= -10) return { word: "strongly south: the door is wide open", tone: "good" };
  if (bz <= -3) return { word: "south: energy is getting in", tone: "good" };
  if (bz < 3) return { word: "near zero: waiting", tone: "mid" };
  return { word: "north: the door is mostly closed", tone: "bad" };
}

/** Dst storm class (common thresholds: −50 moderate, −100 intense, −250 severe). */
export function dstClass(dst: number): string {
  if (dst > -30) return "quiet";
  if (dst > -50) return "weak storm";
  if (dst > -100) return "moderate storm";
  if (dst > -250) return "intense storm";
  return "severe storm";
}

/** Most equatorward latitude, where it is dark now, that reaches at least a
 *  low chance in the OVATION grid. Null if nowhere dark qualifies. */
export function darkReach(cells: Uint8Array, hemi: Hemisphere, at: Date): { lat: number; lon: number } | null {
  const sun = sunAt(at);
  const dir = hemi === "north" ? 1 : -1;
  let best: { lat: number; lon: number } | null = null;
  for (let lon = -180; lon < 180; lon++) {
    for (let a = 20; a <= 90; a++) {
      const lat = dir * a;
      if (activityAt(cells, lat, lon).activity === "unlikely") continue;
      if (skyAt(sun.elevation(lat, lon)) === "dark" && (!best || a < Math.abs(best.lat))) best = { lat, lon };
      break;
    }
  }
  return best;
}

/** Highest observed Kp in SolarRadar's own record (Kp verification bins),
 *  and whether the current value beats it. */
export function ownRecord(bins: { start: string; observed: number | null }[], kpNow: number | null) {
  let max: { kp: number; start: string } | null = null;
  for (const b of bins) if (b.observed != null && (!max || b.observed > max.kp)) max = { kp: b.observed, start: b.start };
  if (!bins.length) return null;
  const since = bins.reduce((m, b) => (b.start < m ? b.start : m), bins[0].start);
  return { since, max, beats: kpNow != null && (!max || kpNow > max.kp) };
}

/** Which Kp level the "strongest since" line ranks (D-045): the measured storm,
 *  or — clearly labelled as hypothetical — Enlil's estimate / NOAA's G forecast
 *  for one that hasn't arrived. Null when there's nothing storm-level to rank. */
export function rankTarget(s: StormState): { kp: number | null; source: "measured" | "enlil" | "noaa" } | null {
  if (s.gNow >= 1 && s.kp != null) return { kp: null, source: "measured" }; // the API ranks its own fresh estimate
  const enlil = s.cme?.kpRange?.length ? Math.max(...s.cme.kpRange) : null;
  if (enlil != null && enlil >= 5) return { kp: enlil, source: "enlil" };
  if (s.watch) return { kp: s.watch.g + 4, source: "noaa" };
  return null;
}

/** Long-run frequency of days reaching a level, as "about N days a year". */
export function perYear(days: number, from: string, to: string): string {
  const years = (Date.parse(to) - Date.parse(from)) / (365.25 * 86400_000);
  if (!(years > 0)) return "";
  const r = days / years;
  return r >= 1 ? `about ${Math.round(r)} day${Math.round(r) === 1 ? "" : "s"} a year` : `about once every ${Math.round(1 / r)} years`;
}
