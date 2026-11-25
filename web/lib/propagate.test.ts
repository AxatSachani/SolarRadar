import { test } from "node:test";
import assert from "node:assert/strict";
import { inTransit, propagate } from "./propagate.ts";

test("each minute arrives L1/speed later; gaps are skipped", () => {
  const rows = [
    { time: "2026-11-25T20:00:00Z", speed: 400, bzGsm: 2 }, // +62.5 min
    { time: "2026-11-25T20:01:00Z", speed: null, bzGsm: -8 }, // no speed: skipped
    { time: "2026-11-25T20:02:00Z", speed: 800, bzGsm: -6 }, // +31.25 min → overtakes
  ];
  const a = propagate(rows);
  assert.equal(a.length, 2);
  assert.equal(a[0].bz, -6); // the fast parcel arrives first
  assert.equal(a[0].arrives, Date.parse("2026-11-25T20:02:00Z") + 1875_000);
  assert.equal(a[1].arrives, Date.parse("2026-11-25T20:00:00Z") + 3750_000);
  const s = inTransit(a, Date.parse("2026-11-25T20:30:00Z"));
  assert.equal(s.count, 2);
  assert.equal(s.minBz, -6);
  assert.equal(s.firstSouth?.bz, -6);
  assert.equal(s.southShare, 0.5);
  assert.equal(inTransit(a, Date.parse("2026-11-25T22:00:00Z")).count, 0);
});
