import { test } from "node:test";
import assert from "node:assert/strict";
import { b0Angle, diskXY } from "./solar.ts";

test("B0 follows its yearly cycle", () => {
  // ≈ 0 near Jun 6 and Dec 7; ≈ +7.25 near Sep 8; ≈ −7.25 near Mar 6.
  assert.ok(Math.abs(b0Angle(new Date("2026-06-06T00:00:00Z"))) < 0.5);
  assert.ok(Math.abs(b0Angle(new Date("2026-12-07T00:00:00Z"))) < 0.5);
  assert.ok(b0Angle(new Date("2026-09-08T00:00:00Z")) > 7);
  assert.ok(b0Angle(new Date("2026-03-06T00:00:00Z")) < -7);
  const nov = b0Angle(new Date("2026-11-26T00:00:00Z"));
  assert.ok(nov > 0.5 && nov < 3, `Nov 26 B0 = ${nov}`);
});

test("disk projection", () => {
  assert.deepEqual(diskXY(0, 0, 0), { x: 0, y: 0 });
  const w = diskXY(0, 90, 0)!;
  assert.ok(Math.abs(w.x - 1) < 1e-9 && Math.abs(w.y) < 1e-9); // west limb
  assert.equal(diskXY(0, 120, 0), null); // far side
  const n = diskXY(30, 0, 0)!;
  assert.ok(Math.abs(n.y - 0.5) < 1e-9);
});
