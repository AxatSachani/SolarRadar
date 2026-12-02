import { test } from "node:test";
import assert from "node:assert/strict";
import { auroraStrength } from "./backdrop.ts";

test("missing or invalid power draws no aurora", () => {
  for (const v of [null, NaN, Infinity, -5, 0]) assert.equal(auroraStrength(v as number | null), 0);
});

test("quiet power is faint, storms saturate, and it never goes down as power rises", () => {
  assert.ok(Math.abs(auroraStrength(14) - 0.305) < 0.01);
  assert.equal(auroraStrength(150), 1);
  assert.equal(auroraStrength(400), 1);
  let prev = 0;
  for (let gw = 1; gw <= 200; gw += 7) {
    const s = auroraStrength(gw);
    assert.ok(s >= prev);
    prev = s;
  }
});
