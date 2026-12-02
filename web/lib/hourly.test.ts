import { test } from "node:test";
import assert from "node:assert/strict";
import { tonightHours } from "./hourly.ts";

// Tromsø, a real winter night: dark ~15:00–07:00 UTC.
const bin = (s: string, level: string, kp: number) => ({
  start: s,
  end: new Date(Date.parse(s) + 3 * 3600_000).toISOString(),
  kp,
  kind: "predicted",
  darkMinutes: 180,
  level,
});
const night = {
  date: "2026-11-26",
  darkStart: "2026-11-26T15:00:00Z",
  darkEnd: "2026-11-27T07:00:00Z",
  darkHours: 16,
  noDarkness: false,
  maxKp: 4,
  level: "possible",
  best: null,
  moonIllumination: 0.5,
  moonPhase: "",
  moonUpHours: 0,
  kpCoveredUntil: "",
  bins: [
    bin("2026-11-26T18:00:00Z", "camera", 3),
    bin("2026-11-26T21:00:00Z", "possible", 4),
    bin("2026-11-27T00:00:00Z", "possible", 4),
    bin("2026-11-27T03:00:00Z", "camera", 3),
  ],
} as never;
const clouds = Array.from({ length: 30 }, (_, i) => {
  const t = Date.parse("2026-11-26T12:00:00Z") + i * 3600_000;
  const hr = new Date(t).getUTCHours();
  return {
    time: new Date(t).toISOString(),
    total: hr === 1 ? 10 : 60,
    low: 0,
    mid: 0,
    high: 0,
    tempC: -4,
    feelsC: -9,
    windKmh: 5,
    gustKmh: 9,
    precipProb: 0,
    visKm: 30,
  };
}) as never;

test("tonight hour by hour", () => {
  const hs = tonightHours(Date.parse("2026-11-26T19:20:00Z"), night, clouds, 69.65, 18.96);
  assert.equal(hs[0].time, "2026-11-26T19:00:00.000Z"); // starts at the current hour
  assert.equal(hs.at(-1)!.time, "2026-11-27T08:00:00.000Z"); // dawn + 1 h
  assert.ok(hs.every((h) => h.sky === "dark" || h.time >= "2026-11-27T06"));
  const best = hs.filter((h) => h.best);
  assert.equal(best.length, 1);
  assert.equal(best[0].time, "2026-11-27T01:00:00.000Z"); // "possible" bin, clearest hour
  assert.equal(best[0].cloud, 10);
  // No best hour when nothing reaches the camera level.
  const quiet = { ...(night as object), bins: (night as { bins: object[] }).bins.map((b) => ({ ...b, level: "unlikely" })) } as never;
  assert.equal(tonightHours(Date.parse("2026-11-26T19:20:00Z"), quiet, clouds, 69.65, 18.96).filter((h) => h.best).length, 0);
  // Polar day / no darkness: nothing.
  assert.equal(tonightHours(0, { ...(night as object), noDarkness: true } as never, clouds, 70, 19).length, 0);
});
