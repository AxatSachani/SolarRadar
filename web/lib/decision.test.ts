import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "./decision.ts";

const night = (level: string, kp: number, extra = {}) =>
  ({
    date: "2026-11-26",
    darkStart: "2026-11-26T17:00:00Z",
    darkEnd: "2026-11-27T06:00:00Z",
    darkHours: 13,
    noDarkness: false,
    maxKp: kp,
    level,
    moonIllumination: 0.2,
    moonUpHours: 2,
    best: { start: "2026-11-26T21:00:00Z", end: "2026-11-27T00:00:00Z", kp, kind: "predicted", level },
    bins: [],
    ...extra,
  }) as never;
const hours = (cloud: number, feels = -10) =>
  Array.from({ length: 14 }, (_, i) => ({
    time: new Date(Date.parse("2026-11-26T17:00:00Z") + i * 3600_000).toISOString(),
    total: cloud,
    low: 0,
    mid: 0,
    high: 0,
    tempC: -5,
    feelsC: feels,
    windKmh: 10,
    gustKmh: 20,
    precipProb: 0,
    visKm: 30,
  })) as never;

test("tonight's call", () => {
  assert.equal(decide(null, night("possible", 5), 30, hours(30), 4.3)!.call, "go");
  assert.equal(decide(null, night("possible", 5), 95, hours(95), 4.3)!.call, "stay"); // clouds
  assert.equal(decide(null, night("unlikely", 2), 10, hours(10), 6.3)!.call, "stay"); // too far south
  assert.equal(decide(null, night("camera", 4), 20, hours(20), 4.6)!.call, "maybe");
  assert.equal(decide(null, night("possible", 5, { noDarkness: true, darkStart: null }), 0, hours(0), 0)!.call, "stay");
  // Live verdict overrides the forecast.
  const v = { level: "likely", sky: "dark", overheadProbability: 60, horizonProbability: 70 } as never;
  assert.equal(decide(v, night("unlikely", 2), 20, hours(20), 6)!.call, "go");
  assert.match(decide(null, night("possible", 5), 30, hours(30, -22), 4.3)!.dress!, /feels like −22 °C/);
  // Low live verdict + good night → "later", not a bare contradiction.
  const quiet = { level: "unlikely", sky: "dark", overheadProbability: 2, horizonProbability: 5 } as never;
  assert.match(decide(quiet, night("possible", 5), 30, hours(30), 4.3)!.title, /later tonight/);
  // Names the hour strip's best hour when given, so the two never disagree.
  const withBest = decide(null, night("possible", 5), 30, hours(30), 4.3, "UTC", { time: "2026-11-27T01:00:00Z", cloud: 12 })!;
  assert.ok(
    withBest.reasons.some((r) => r.includes("best hour 01:00") && r.includes("12% cloud")),
    withBest.reasons.join(" | "),
  );
});
