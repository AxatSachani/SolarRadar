import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivalClock, bzRead, dstClass, gFromKp, ownRecord, stormState } from "./storm.ts";
import type { Now } from "./types.ts";

// Test fixtures only (never used at runtime).
const T = Date.parse("2026-12-03T12:00:00Z");
const fixture = (kp: number | null, status = "fresh", arrival?: string, g?: number) =>
  ({
    kpEstimate: { status, latest: kp == null ? null : { time: "2026-12-03T11:57:00Z", kp, kind: "estimated", binMinutes: 1 } },
    cmes: {
      status: "fresh",
      count7d: 1,
      earthDirected: arrival ? [{ id: "x", start: "2026-12-01T00:00Z", earthArrival: arrival, earthGlancing: false, impacts: [] }] : [],
    },
    scales: { status: "fresh", days: g ? [{ offset: 1, time: "2026-12-04T00:00:00Z", g, gText: "minor" }] : [] },
  }) as unknown as Pick<Now, "kpEstimate" | "cmes" | "scales">;

test("G level from Kp", () => {
  assert.deepEqual([4.67, 5, 5.67, 6, 7.33, 8, 9].map(gFromKp), [0, 1, 1, 2, 3, 4, 5]);
});

test("storm mode: measured storm beats a forecast; quiet with nothing coming is null", () => {
  assert.equal(stormState(fixture(6), T)?.mode, "storm");
  assert.equal(stormState(fixture(6), T)?.gNow, 2);
  assert.equal(stormState(fixture(2, "fresh", "2026-12-04T10:00:00Z"), T)?.mode, "incoming");
  assert.equal(stormState(fixture(2, "fresh", undefined, 1), T)?.watch?.g, 1);
  assert.equal(stormState(fixture(2), T), null);
  // A stale Kp estimate never declares a storm.
  assert.equal(stormState(fixture(7, "stale"), T), null);
  // An arrival more than 72 h out, or whose window closed, is ignored.
  assert.equal(stormState(fixture(2, "fresh", "2026-12-08T00:00:00Z"), T), null);
  assert.equal(stormState(fixture(2, "fresh", "2026-12-02T12:00:00Z"), T), null);
  assert.ok(stormState(fixture(2, "fresh", "2026-12-03T05:00:00Z"), T)?.cme);
});

test("a glancing CME that Enlil puts below storm level does not trigger; preview is labelled", () => {
  const f = fixture(2, "fresh", "2026-12-04T10:00:00Z");
  (f.cmes.earthDirected[0] as { kpRange?: number[] }).kpRange = [2, 4];
  assert.equal(stormState(f, T), null);
  const p = stormState(f, T, true)!;
  assert.equal(p.preview, true);
  assert.equal(p.cme, null);
  assert.equal(stormState(fixture(6), T, true)!.preview, false);
  (f.cmes.earthDirected[0] as { kpRange?: number[] }).kpRange = [4, 6];
  assert.ok(stormState(f, T)?.cme);
});

test("arrival countdown and ±10 h window", () => {
  const c = arrivalClock("2026-12-04T10:30:00Z", T);
  assert.equal(c.text, "22 h 30 min");
  assert.equal(c.past, false);
  assert.equal(c.inWindow, false);
  assert.equal(c.from, "2026-12-04T00:30:00.000Z");
  assert.ok(arrivalClock("2026-12-03T18:00:00Z", T).inWindow);
  assert.ok(arrivalClock("2026-12-03T10:00:00Z", T).past);
});

test("Bz and Dst readings", () => {
  assert.equal(bzRead(null), null);
  assert.equal(bzRead(-12)?.tone, "good");
  assert.equal(bzRead(1)?.tone, "mid");
  assert.equal(bzRead(6)?.tone, "bad");
  assert.deepEqual([-10, -40, -80, -180, -412].map(dstClass), ["quiet", "weak storm", "moderate storm", "intense storm", "severe storm"]);
});

test("own record: highest observed Kp in our tracking and whether now beats it", () => {
  const bins = [
    { start: "2026-11-25T21:00:00Z", observed: 3 },
    { start: "2026-11-27T00:00:00Z", observed: 4.67 },
    { start: "2026-11-30T00:00:00Z", observed: null },
  ];
  const r = ownRecord(bins, 5.33)!;
  assert.equal(r.since, "2026-11-25T21:00:00Z");
  assert.equal(r.max?.kp, 4.67);
  assert.equal(r.beats, true);
  assert.equal(ownRecord(bins, 4)!.beats, false);
  assert.equal(ownRecord([], 5), null);
});

import { perYear, rankTarget } from "./storm.ts";

test("rank target: measured storm, else Enlil's estimate, else NOAA's G forecast", () => {
  assert.deepEqual(rankTarget(stormState(fixture(6), T)!), { kp: null, source: "measured" });
  const f = fixture(2, "fresh", "2026-12-04T10:00:00Z");
  (f.cmes.earthDirected[0] as { kpRange?: number[] }).kpRange = [5, 7];
  assert.deepEqual(rankTarget(stormState(f, T)!), { kp: 7, source: "enlil" });
  assert.deepEqual(rankTarget(stormState(fixture(2, "fresh", undefined, 2), T)!), { kp: 6, source: "noaa" });
  assert.equal(rankTarget(stormState(fixture(2), T, true)!), null);
});

test("per-year wording", () => {
  assert.equal(perYear(27, "1932-01-01", "2026-12-01"), "about once every 4 years");
  assert.equal(perYear(769, "1932-01-01", "2026-12-01"), "about 8 days a year");
  assert.equal(perYear(5, "x", "y"), "");
});
