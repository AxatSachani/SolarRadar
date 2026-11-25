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
