import { test } from "node:test";
import assert from "node:assert/strict";
import { IMPACTS, rScale } from "./scales.ts";

test("R-scale thresholds follow NOAA (M1, M5, X1, X10, X20)", () => {
  assert.deepEqual([9e-6, 1e-5, 5e-5, 1e-4, 1e-3, 2e-3].map(rScale), [0, 1, 2, 3, 4, 5]);
  for (const k of ["R", "S", "G"] as const) assert.equal(IMPACTS[k].levels.length, 6);
});
