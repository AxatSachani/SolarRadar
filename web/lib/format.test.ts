import { test } from "node:test";
import assert from "node:assert/strict";
import { bzLabel, formatUTC, kpLabel, kpThirds, relativeTime, roundCoord } from "./format.ts";

const now = new Date("2026-11-25T18:10:00Z");

test("formatUTC shows date only when not today (UTC)", () => {
  assert.equal(formatUTC("2026-11-25T18:02:00Z", now), "18:02 UTC");
  assert.equal(formatUTC("2026-11-24T21:00:00Z", now), "Nov 24, 21:00 UTC");
});

test("relativeTime past and future", () => {
  assert.equal(relativeTime("2026-11-25T18:04:00Z", now), "6 min ago");
  assert.equal(relativeTime("2026-11-25T15:00:00Z", now), "3 h ago");
  assert.equal(relativeTime("2026-11-25T21:00:00Z", now), "in 3 h");
  assert.equal(relativeTime("2026-11-25T18:09:40Z", now), "just now");
});

test("kp labels follow the NOAA G-scale", () => {
  assert.equal(kpLabel(1), "quiet");
  assert.equal(kpLabel(4.33), "active");
  assert.equal(kpLabel(5), "G1 minor storm");
  assert.equal(kpLabel(9), "G5 extreme storm");
});

test("kp thirds notation", () => {
  assert.equal(kpThirds(3.33), "3+");
  assert.equal(kpThirds(3.67), "4−");
  assert.equal(kpThirds(4), "4");
});

test("coordinates are rounded to whole degrees", () => {
  assert.equal(roundCoord(64.84), 65);
  assert.equal(roundCoord(-147.72), -148);
});

test("bz wording", () => {
  assert.equal(bzLabel(-12), "strongly south: favorable");
  assert.equal(bzLabel(2), "near zero: neutral");
});

import { flareClass, fmtClock, fmtDay, fmtDuration, gScale, nightName } from "./format.ts";

test("local time helpers", () => {
  assert.equal(fmtClock("2026-11-25T19:10:00Z", "Europe/Oslo"), "20:10");
  assert.equal(fmtClock("2026-11-25T19:10:00Z", "UTC"), "19:10");
  assert.equal(fmtDay("2026-11-25T23:30:00Z", "Europe/Oslo"), "Thu 26 Nov");
  assert.equal(fmtClock("2026-11-25T19:10:00Z", "Not/AZone").length, 5); // falls back, never throws
  assert.equal(fmtDuration(42), "42 min");
  assert.equal(fmtDuration(65), "1 h 05 min");
  assert.equal(nightName("2026-11-25", "2026-11-25"), "Tonight");
  assert.equal(nightName("2026-11-26", "2026-11-25"), "Tomorrow night");
  assert.equal(nightName("2026-11-27", "2026-11-25"), "Fri night");
});

test("scales", () => {
  assert.deepEqual([4.67, 5, 6.33, 9].map(gScale), [0, 1, 2, 5]);
  assert.equal(flareClass(3.2e-6), "C3.2");
  assert.equal(flareClass(1.2e-4), "X1.2");
  assert.equal(flareClass(5e-9), "A0.5");
});
