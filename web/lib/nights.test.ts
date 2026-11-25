import { test } from "node:test";
import assert from "node:assert/strict";
import { bestNightIndex } from "./nights.ts";

const n = (level: string | null, kp = 0) => ({ best: level ? { level, kp } : null }) as never;

test("best night: level first, then Kp; none without darkness", () => {
  assert.equal(bestNightIndex([n("camera", 6), n("possible", 5), n("possible", 5.33)]), 2);
  assert.equal(bestNightIndex([n("good", 4), n("possible", 7)]), 0);
  assert.equal(bestNightIndex([n(null), n(null)]), -1);
});
