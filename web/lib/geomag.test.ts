import { test } from "node:test";
import assert from "node:assert/strict";
import { geomagneticLatitude, kpNeeded } from "./geomag.ts";

// Golden values from the Go API (/v1/aurora/point local block, 2026-11-26).
test("matches the Go implementation", () => {
  assert.equal(Math.round(geomagneticLatitude(52, 0) * 10) / 10, 53.8);
  assert.equal(Math.round(geomagneticLatitude(70, 19) * 10) / 10, 67.8);
  assert.ok(Math.abs(kpNeeded(geomagneticLatitude(52, 0)).kp - 6.333333333333333) < 1e-12);
  assert.deepEqual(kpNeeded(geomagneticLatitude(70, 19)), { kp: 0, reachable: true });
  assert.equal(kpNeeded(geomagneticLatitude(23, 72.6)).reachable, false);
});
