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
