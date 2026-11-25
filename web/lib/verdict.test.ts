import { test } from "node:test";
import assert from "node:assert/strict";
import { CELLS, LATS } from "./auroraMap.ts";
import { finalLevel, verdictsFor } from "./verdict.ts";

test("sky rule matches the Go verdict (SPEC step 5)", () => {
  assert.equal(finalLevel("likely", "bright"), "not_now");
  assert.equal(finalLevel("low", "bright"), "not_now");
  assert.equal(finalLevel("unlikely", "bright"), "unlikely");
  assert.equal(finalLevel("low", "twilight"), "unlikely");
  assert.equal(finalLevel("possible", "twilight"), "possible");
  assert.equal(finalLevel("low", "dark"), "low");
});

test("verdictsFor: Fairbanks winter night with 60% overhead is likely", () => {
  const g = new Uint8Array(CELLS);
  g[(360 - 148) * LATS + 65 + 90] = 60;
  const [v] = verdictsFor(g, [{ lat: 64.84, lon: -147.72 }], new Date("2026-01-15T09:50:00Z"));
  assert.equal(v.sky, "dark");
  assert.equal(v.level, "likely");
  // Same grid at local noon in summer: too bright.
  const [n] = verdictsFor(g, [{ lat: 64.84, lon: -147.72 }], new Date("2026-06-21T21:50:00Z"));
  assert.equal(n.level, "not_now");
});
