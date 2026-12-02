// Tonight's call: one clear answer — go / maybe / stay — from the verdict,
// NOAA's Kp outlook for tonight, clouds, darkness and the Moon, by fixed
// rules (tested). It never adds information: every reason quotes a value
// shown elsewhere on the page.
import type { CloudHour, Night, Verdict } from "./types";
import { fmtClock, zoneName } from "./format.ts";

export type Call = "go" | "maybe" | "stay";
export type Decision = { call: Call; title: string; reasons: string[]; dress: string | null };

const R: Record<string, number> = { good: 3, possible: 2, camera: 1, unlikely: 0, daylight: -1 };

/** "−6" with a true minus sign. */
export const degC = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${Math.abs(Math.round(n))} °C`;
const needText = (k: number | null) => (k == null ? "?" : k < 0.2 ? "any Kp (always in range here)" : `about ${k.toFixed(1)}`);

/** Weather while dark tonight: coldest feels-like, windiest, wettest hour. */
export function darkWeather(hours: CloudHour[], night: Night | null) {
  if (!night?.darkStart || !night.darkEnd) return null;
  const s = Date.parse(night.darkStart) - 3600_000;
  const e = Date.parse(night.darkEnd);
  const hs = hours.filter((h) => Date.parse(h.time) >= s && Date.parse(h.time) < e);
  if (!hs.length) return null;
  const pick = (f: (h: CloudHour) => number | null, cmp: (a: number, b: number) => boolean) =>
    hs.reduce<number | null>((m, h) => {
      const v = f(h);
      return v == null ? m : m == null || cmp(v, m) ? v : m;
    }, null);
  return {
    minTemp: pick(
      (h) => h.tempC,
      (a, b) => a < b,
    ),
    minFeels: pick(
      (h) => h.feelsC,
      (a, b) => a < b,
    ),
    maxWind: pick(
      (h) => h.windKmh,
      (a, b) => a > b,
    ),
    maxPrecip: pick(
      (h) => h.precipProb,
      (a, b) => a > b,
    ),
    meanCloud: Math.round(hs.reduce((a, h) => a + h.total, 0) / hs.length),
  };
}

export function decide(
  v: Verdict | null,
  night: Night | null,
  cloudNow: number | null,
  hours: CloudHour[],
  needKp: number | null,
  tz?: string,
  /** The hour strip's best hour (lib/hourly), so both name the same time. */
  bestHour?: { time: string; cloud: number | null } | null,
): Decision | null {
  if (!night) return null;
  const w = darkWeather(hours, night);
  const cloud = w?.meanCloud ?? null;
  const best = night.best;
  const lvl = best ? (R[best.level] ?? 0) : -1;
  const reasons: string[] = [];
  const dress =
    w?.minFeels != null
      ? `Dress for ${degC(w.minTemp ?? w.minFeels)}${w.minFeels < (w.minTemp ?? w.minFeels) - 2 ? `, feels like ${degC(w.minFeels)}` : ""}${w.maxWind != null && w.maxWind >= 25 ? `, wind to ${Math.round(w.maxWind)} km/h` : ""}${w.maxPrecip != null && w.maxPrecip >= 40 ? `, ${w.maxPrecip}% chance of rain/snow` : ""}.`
      : null;

  // Happening now beats the forecast.
  const nowStrong = v && (v.level === "likely" || v.level === "possible") && v.sky === "dark" && (cloudNow == null || cloudNow < 70);
  if (nowStrong) {
    return {
      call: "go",
      title: "Aurora is possible overhead or on your horizon right now",
      reasons: [
        `NOAA's model: ${v!.overheadProbability}% overhead, ${v!.horizonProbability}% on the horizon`,
        cloudNow != null ? `${cloudNow}% cloud right now` : "dark sky",
      ],
      dress,
    };
  }
  if (night.noDarkness || !night.darkStart) return { call: "stay", title: "No dark sky tonight", reasons: ["The Sun stays above −12° all night"], dress: null };
  if (lvl <= 0) {
    reasons.push(best ? `NOAA's highest Kp tonight is ${best.kp.toFixed(1)}; this place needs ${needText(needKp)}` : "Activity too low for this latitude");
    if (cloud != null) reasons.push(`${cloud}% cloud while dark`);
    return { call: "stay", title: "Not enough activity this far from the pole", reasons, dress };
  }
  if (cloud != null && cloud >= 85) {
    return {
      call: "stay",
      title: "Clouds will likely hide it",
      reasons: [
        `${cloud}% cloud forecast while dark`,
        `Activity would be enough (Kp ${best!.kp.toFixed(1)}; this place needs ${needText(needKp)})`,
        "A clearer spot may be within a drive — see Plan › Clearer skies in the live view",
      ],
      dress,
    };
  }
  const window = bestHour
    ? `best hour ${fmtClock(bestHour.time, tz)} ${zoneName(tz)}${bestHour.cloud != null ? ` (${bestHour.cloud}% cloud)` : ""}`
    : `best ${fmtClock(best!.start, tz)}–${fmtClock(best!.end, tz)} ${zoneName(tz)}`;
  reasons.push(`NOAA forecasts Kp ${best!.kp.toFixed(1)} (${best!.kind}); this place needs ${needText(needKp)}; ${window}`);
  if (cloud != null) reasons.push(`${cloud}% cloud while dark`);
  if (night.moonIllumination > 0.7 && night.moonUpHours > night.darkHours / 2)
    reasons.push(`bright Moon (${Math.round(night.moonIllumination * 100)}%) washes out faint displays`);
  if (lvl >= 2 && (cloud == null || cloud <= 60)) {
    // The live verdict can be low now while the night as a whole looks good:
    // say "later" so the headline and the call don't seem to contradict.
    const quietNow = v && (v.level === "unlikely" || v.level === "not_now" || v.level === "low");
    return { call: "go", title: quietNow ? "Quiet right now — worth going out later tonight" : "Worth going out tonight", reasons, dress };
  }
  return {
    call: "maybe",
    title: lvl === 1 ? "A camera may catch a glow on the horizon" : "Partly cloudy: keep an eye on the sky",
    reasons,
    dress,
  };
}
