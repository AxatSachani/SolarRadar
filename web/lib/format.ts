// Pure formatting helpers. No React, no DOM — unit-tested in format.test.ts.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "18:02 UTC", or "Nov 24, 18:02 UTC" when not on the same UTC day as `now`. */
export function formatUTC(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  const sameDay = d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth() && d.getUTCDate() === now.getUTCDate();
  return sameDay ? hm : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hm}`;
}

/** Human age: "just now", "6 min ago", "3 h ago", "2 days ago"; future: "in 3 h". */
export function relativeTime(iso: string, now: Date): string {
  const sec = Math.round((now.getTime() - new Date(iso).getTime()) / 1000);
  const abs = Math.abs(sec);
  let s: string;
  if (abs < 60) return "just now";
  if (abs < 3600) s = `${Math.round(abs / 60)} min`;
  else if (abs < 48 * 3600) s = `${Math.round(abs / 3600)} h`;
  else s = `${Math.round(abs / 86400)} days`;
  return sec >= 0 ? `${s} ago` : `in ${s}`;
}

/** Geomagnetic activity words for a Kp value (NOAA G-scale above Kp 5). */
export function kpLabel(kp: number): string {
  if (kp >= 9) return "G5 extreme storm";
  if (kp >= 8) return "G4 severe storm";
  if (kp >= 7) return "G3 strong storm";
  if (kp >= 6) return "G2 moderate storm";
  if (kp >= 5) return "G1 minor storm";
  if (kp >= 4) return "active";
  if (kp >= 3) return "unsettled";
  return "quiet";
}

/** Kp is published in thirds; show "4+", "4-", "4" the way NOAA writes it. */
export function kpThirds(kp: number): string {
  const whole = Math.round(kp);
  const diff = kp - whole;
  if (diff > 0.2) return `${whole}+`;
  if (diff < -0.2) return `${whole}−`;
  return String(whole);
}

export function formatLat(lat: number): string {
  return `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"}`;
}

export function formatLon(lon: number): string {
  return `${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`;
}

/** Round a coordinate to whole degrees before it ever leaves the browser (D-006). */
export function roundCoord(v: number): number {
  return Math.round(v);
}

/** Bz guidance in words: southward (negative) Bz couples solar wind energy into Earth's field. */
export function bzLabel(bz: number): string {
  if (bz <= -10) return "strongly south: favorable";
  if (bz <= -3) return "south: somewhat favorable";
  if (bz < 3) return "near zero: neutral";
  return "north: unfavorable";
}

export function speedLabel(v: number): string {
  if (v >= 700) return "very fast";
  if (v >= 500) return "fast";
  if (v >= 350) return "typical";
  return "slow";
}

// ---------- local-time helpers (planner, sky) ----------

function dtf(tz: string | undefined, opts: Intl.DateTimeFormatOptions) {
  try {
    return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: tz });
  } catch {
    return new Intl.DateTimeFormat("en-GB", opts); // unknown zone: viewer's own
  }
}

/** "21:40" in the given IANA zone (viewer's zone if undefined). */
export function fmtClock(iso: string, tz?: string): string {
  return dtf(tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** "Thu 26 Nov" in the given zone. */
export function fmtDay(iso: string, tz?: string): string {
  return dtf(tz, { weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
}

/** Short zone name, e.g. "CET", "GMT+1", for labeling local times. */
export function zoneName(tz?: string, at: Date = new Date()): string {
  const part = dtf(tz, { timeZoneName: "short" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? "local";
}

/** "1 h 05 min", "42 min". */
export function fmtDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** Evening label for an outlook night ("2026-11-26") relative to the first night. */
export function nightName(date: string, first: string): string {
  const d = Math.round((Date.parse(date) - Date.parse(first)) / 86400_000);
  if (d === 0) return "Tonight";
  if (d === 1) return "Tomorrow night";
  return `${new Date(date + "T12:00:00Z").toUTCString().slice(0, 3)} night`;
}

/** NOAA G-scale number for a Kp value (0 below Kp 5). */
export function gScale(kp: number): number {
  return kp >= 9 ? 5 : kp >= 8 ? 4 : kp >= 7 ? 3 : kp >= 6 ? 2 : kp >= 5 ? 1 : 0;
}

/** X-ray class letter + number from flux (W/m²), e.g. 3.2e-6 → "C3.2". */
export function flareClass(flux: number): string {
  const classes: [string, number][] = [
    ["X", 1e-4],
    ["M", 1e-5],
    ["C", 1e-6],
    ["B", 1e-7],
    ["A", 1e-8],
  ];
  for (const [c, base] of classes) if (flux >= base) return `${c}${(flux / base).toFixed(1)}`;
  return `A${(flux / 1e-8).toFixed(1)}`;
}
