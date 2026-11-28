import { test } from "node:test";
import assert from "node:assert/strict";
import { nearSummary } from "./sightings.ts";

const cell = (lat: number, lon: number, count: number, strongest: string, latest: string) => ({ lat, lon, count, strongest, latest, byIntensity: {} }) as never;

test("reports near a place", () => {
  const now = Date.parse("2026-11-28T21:00:00Z");
  const cells = [
    cell(70, 19, 3, "visible", "2026-11-28T20:50:00Z"), // Tromsø cell, recent
    cell(69, 18, 1, "strong", "2026-11-28T20:10:00Z"), // ~120 km, 50 min ago
    cell(60, 11, 5, "faint", "2026-11-28T20:55:00Z"), // Oslo, far away
    cell(70, 20, 2, "camera", "2026-11-28T18:00:00Z"), // too old
  ];
  const s = nearSummary(cells, 69.6, 18.9, 300, 3600_000, now);
  assert.equal(s.count, 4);
  assert.equal(s.cells, 2);
  assert.equal(s.strongest, "strong");
  assert.equal(s.latest, "2026-11-28T20:50:00Z");
  assert.ok(s.nearestKm! < 60, String(s.nearestKm));
  assert.equal(nearSummary(cells, 40, -3, 300, 3600_000, now).count, 0);
});
