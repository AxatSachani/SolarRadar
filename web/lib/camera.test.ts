import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraAdvice } from "./camera.ts";

test("camera advice follows conditions", () => {
  const faint = cameraAdvice(8, 0, false, true);
  assert.equal(faint.iso, 3200);
  assert.equal(faint.seconds, 12);
  const strong = cameraAdvice(70, 0, false, true);
  assert.ok(strong.seconds < faint.seconds && strong.iso < faint.iso);
  assert.equal(cameraAdvice(8, 0.95, true, true).iso, 1600); // bright Moon: one stop less
  assert.equal(cameraAdvice(8, 0.95, false, true).iso, 3200); // Moon below horizon: no change
  assert.ok(cameraAdvice(30, 0, false, false).seconds <= 4); // twilight
});

import { shotPlan } from "./camera.ts";

test("shot plan: where to point, Moon in frame, fast storms", () => {
  const base = cameraAdvice(25, 0.8, true, true);
  const look = { kind: "aurora" as const, bearing: 0, compass: "N", topElev: 6.4 };
  const p = shotPlan(base, look, { altitude: 20, azimuth: 20, illumination: 0.8 }, 2);
  assert.match(p.point, /^Point N, low: the top of the glow is about 6° up/);
  assert.equal(p.moonInFrame, true);
  assert.equal(shotPlan(base, look, { altitude: 20, azimuth: 180, illumination: 0.8 }, 2).moonInFrame, false);
  assert.equal(shotPlan(base, look, { altitude: -5, azimuth: 0, illumination: 0.8 }, 2).moonText, "Moon below the horizon");
  // Bearings wrap: 350° vs 10° is 20° apart.
  assert.equal(shotPlan(base, { ...look, bearing: 350 }, { altitude: 10, azimuth: 10, illumination: 0.9 }, 2).moonInFrame, true);
  const storm = shotPlan(cameraAdvice(25, 0, false, true), look, { altitude: -1, azimuth: 0, illumination: 0 }, 6);
  assert.ok(storm.fast && storm.seconds <= 3);
  assert.match(shotPlan(base, { ...look, topElev: -3.2 }, { altitude: -1, azimuth: 0, illumination: 0 }, 1).point, /below your horizon/);
  assert.match(
    shotPlan(base, { kind: "pole", bearing: 0, compass: "N", topElev: null }, { altitude: -1, azimuth: 0, illumination: 0 }, 1).point,
    /poleward horizon/,
  );
});
