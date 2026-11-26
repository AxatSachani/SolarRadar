import { test } from "node:test";
import assert from "node:assert/strict";
import { bestNightIndex, freshNights } from "./nights.ts";

const n = (level: string | null, kp = 0) => ({ best: level ? { level, kp } : null }) as never;

test("best night: level first, then Kp; none without darkness", () => {
  assert.equal(bestNightIndex([n("camera", 6), n("possible", 5), n("possible", 5.33)]), 2);
  assert.equal(bestNightIndex([n("good", 4), n("possible", 7)]), 0);
  assert.equal(bestNightIndex([n(null), n(null)]), -1);
});


const fn = (date: string, darkEnd: string | null, noDarkness = false) => ({ date, darkStart: darkEnd ? "x" : null, darkEnd, noDarkness }) as never;

test("freshNights drops a night once its darkness has ended", () => {
  const nights = [fn("2026-11-25", "2026-11-26T06:10:00Z"), fn("2026-11-26", "2026-11-27T06:12:00Z")];
  assert.equal(freshNights(nights, Date.parse("2026-11-26T05:00:00Z")).length, 2); // still dark
  const after = freshNights(nights, Date.parse("2026-11-26T06:20:00Z"));
  assert.deepEqual(after.map((x: { date: string }) => x.date), ["2026-11-26"]);
  // Polar day: no darkness at all is still "tonight".
  assert.equal(freshNights([fn("2026-06-20", null, true)], Date.parse("2026-06-20T12:00:00Z")).length, 1);
});
