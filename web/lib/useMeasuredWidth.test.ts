import { test } from "node:test";
import assert from "node:assert/strict";
import { snapWidth } from "./useMeasuredWidth.ts";

test("chart width snaps to 8 px and stays within bounds", () => {
  assert.equal(snapWidth(1371), 1368);
  assert.equal(snapWidth(350), 352);
  assert.equal(snapWidth(120), 280);
  assert.equal(snapWidth(5000), 1600);
});

test("an unmeasured element reports no width", () => {
  for (const v of [0, -3, NaN]) assert.equal(snapWidth(v), 0);
});
