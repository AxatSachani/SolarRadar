// Today's space weather in plain words, generated from live values by fixed
// rules (no free text, no model) so it can never claim more than the data.
import type { Now } from "./types";

const day = (iso: string) => new Date(iso).toUTCString().slice(0, 3);

export function briefing(d: Now, nowMs: number): string[] {
  const out: string[] = [];
  const cls = d.xray.class ?? "";
  const flare = d.xray.latestFlare?.latestEvent?.maxClass ?? "";
  out.push(
    !cls
      ? "Solar X-ray data is unavailable right now."
      : /^X/.test(cls)
        ? `The Sun is erupting: a major X-class flare (${cls}) is under way.`
        : /^M/.test(cls)
          ? `The Sun is active, with an M-class flare (${cls}) in progress.`
          : /^[MX]/.test(flare)
            ? `The Sun is calm now (${cls}) after a ${flare} flare earlier.`
            : `The Sun is quiet (X-ray level ${cls}).`,
  );
  const v = d.solarWind.speed;
  const bz = d.solarWind.bzGsm;
  const south = d.drivers.southward.minutes;
  if (v != null) {
    const speed = v >= 600 ? "fast" : v >= 450 ? "brisk" : "slow";
    const field =
      bz == null
        ? ""
        : south >= 30
          ? `, and its magnetic field has pointed south for ${south} minutes — good for aurora`
          : bz < -5
            ? ", with a southward field — good for aurora"
            : bz > 0
              ? ", with a northward field that keeps Earth's magnetosphere mostly closed"
              : "";
    out.push(`The solar wind reaching Earth is ${speed} (${Math.round(v)} km/s)${field}.`);
  }
  const sh = d.drivers.shock;
  if (sh && nowMs - Date.parse(sh.time) < 3 * 3600_000) {
    out.push(
      `A possible shock (speed ${sh.speedBefore}→${sh.speedAfter} km/s) hit the L1 monitor at ${new Date(sh.time).toISOString().slice(11, 16)} UTC — often a CME arriving.`,
    );
  }
  const kp = d.kpEstimate.latest?.kp;
  if (kp != null) {
    out.push(
      kp >= 7
        ? `A strong geomagnetic storm is in progress (Kp ≈ ${kp.toFixed(1)}): aurora may reach mid-latitudes.`
        : kp >= 5
          ? `A geomagnetic storm is in progress (Kp ≈ ${kp.toFixed(1)}): aurora may be visible well south of the Arctic.`
          : kp >= 4
            ? `Earth's magnetic field is active (Kp ≈ ${kp.toFixed(1)}).`
            : `Earth's magnetic field is quiet (Kp ≈ ${kp.toFixed(1)}): aurora mostly stays over the Arctic.`,
    );
  }
  const storms = (d.scales.days ?? []).filter((x) => x.offset >= 1 && (x.g ?? 0) >= 1);
  if (storms.length) {
    const peak = storms.reduce((m, x) => ((x.g ?? 0) > (m.g ?? 0) ? x : m), storms[0]);
    out.push(
      `NOAA forecasts G${peak.g} (${peak.gText ?? "minor"}) storm conditions on ${day(peak.time)}${storms.length > 1 ? ` (storm-level days: ${storms.map((x) => day(x.time)).join(", ")})` : ""}.`,
    );
  }
  const cme = d.cmes.earthDirected.find((c) => c.earthArrival && Date.parse(c.earthArrival) > nowMs);
  if (cme) out.push(`A coronal mass ejection is modeled to reach Earth around ${new Date(cme.earthArrival!).toUTCString().slice(0, 22)} UTC (±10 h).`);
  return out;
}
