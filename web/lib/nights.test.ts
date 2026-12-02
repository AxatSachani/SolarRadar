import { test } from "node:test";
import assert from "node:assert/strict";
import { bestNightIndex, freshNights } from "./nights.ts";

const n = (level: string | null, kp = 0) => ({ best: level ? { level, kp } : null }) as never;

test("best night: level first, then Kp; none without darkness", () => {
  assert.equal(bestNightIndex([n("camera", 6), n("possible", 5), n("possible", 5.33)]), 2);
  assert.equal(bestNightIndex([n("good", 4), n("possible", 7)]), 0);
  assert.equal(bestNightIndex([n(null), n(null)]), -1);
});

test("best night: clouds break ties within the same level", () => {
  const d = (date: string, level: string, kp: number) => ({ date, best: { level, kp } }) as never;
  const nights = [d("a", "good", 4), d("b", "good", 3), d("c", "good", 2)];
  // Without clouds: highest Kp wins.
  assert.equal(bestNightIndex(nights), 0);
  // Same level: the clearest night wins (94/95/65 → the 65% night).
  assert.equal(bestNightIndex(nights, { a: 94, b: 95, c: 65 }), 2);
  // < 5 points apart counts as a tie → Kp decides.
  assert.equal(bestNightIndex(nights, { a: 60, b: 62, c: 63 }), 0);
  // A higher level still beats a clearer sky.
  assert.equal(bestNightIndex([d("a", "possible", 5), d("b", "camera", 3)], { a: 90, b: 10 }), 0);
  // A night without a cloud forecast never wins on clouds.
  assert.equal(bestNightIndex([d("a", "good", 2), d("b", "good", 5)], { a: 50, b: null }), 0);
});

const fn = (date: string, darkEnd: string | null, noDarkness = false) => ({ date, darkStart: darkEnd ? "x" : null, darkEnd, noDarkness }) as never;

test("freshNights drops a night once its darkness has ended", () => {
  const nights = [fn("2026-11-25", "2026-11-26T06:10:00Z"), fn("2026-11-26", "2026-11-27T06:12:00Z")];
  assert.equal(freshNights(nights, Date.parse("2026-11-26T05:00:00Z")).length, 2); // still dark
  const after = freshNights(nights, Date.parse("2026-11-26T06:20:00Z"));
  assert.deepEqual(
    after.map((x: { date: string }) => x.date),
    ["2026-11-26"],
  );
  // Polar day: no darkness at all is still "tonight".
  assert.equal(freshNights([fn("2026-06-20", null, true)], Date.parse("2026-06-20T12:00:00Z")).length, 1);
});
