import { test } from "node:test";
import assert from "node:assert/strict";
import { briefing } from "./briefing.ts";

const base = {
  xray: { class: "B1.4", latestFlare: { latestEvent: { maxClass: "B5.0" } } },
  solarWind: { speed: 380, bzGsm: 3 },
  drivers: { southward: { minutes: 0 }, shock: null },
  kpEstimate: { latest: { kp: 1.33 } },
  scales: { days: [{ offset: 1, time: "2026-11-26T00:00:00Z", g: 1, gText: "minor" }] },
  cmes: { earthDirected: [{ earthArrival: "2026-11-28T11:00:00Z" }] },
} as never;

test("briefing states only what the data says", () => {
  const b = briefing(base, Date.parse("2026-11-25T22:00:00Z"));
  assert.match(b[0], /quiet \(X-ray level B1.4\)/);
  assert.match(b[1], /slow \(380 km\/s\), with a northward field/);
  assert.match(b[2], /quiet \(Kp ≈ 1.3\)/);
  assert.match(b[3], /G1 \(minor\) storm conditions on Thu/);
  assert.match(b[4], /Sat, 28 Nov 2026 11:00 UTC/);
  // After the modeled arrival, no CME sentence.
  assert.equal(briefing(base, Date.parse("2026-11-29T00:00:00Z")).length, 4);
});
