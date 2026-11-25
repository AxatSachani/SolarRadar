import { test } from "node:test";
import assert from "node:assert/strict";
import { CELLS, LATS } from "./auroraMap.ts";
import { apparentElevation, azDiff, distanceBearing, skyStops, terminatorScale, visibleCurtains } from "./sky.ts";

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

test("apparent elevation of aurora by distance", () => {
  assert.ok(near(apparentElevation(110, 0.001), 90, 0.01));
  // 1,000 km away: base (100 km) ≈ 1.3°, top (250 km) ≈ 9.3°.
  assert.ok(near(apparentElevation(250, 1000), 9.25, 0.1));
  assert.ok(apparentElevation(100, 1000) > 0.5 && apparentElevation(100, 1000) < 2);
  // Beyond ~1,760 km even the 250 km top is below the horizon.
  assert.ok(apparentElevation(250, 1800) < 0);
  assert.ok(apparentElevation(250, 1700) > 0);
});

test("distance and bearing", () => {
  const { km, bearing } = distanceBearing(60, 25, 70, 25); // due north
  assert.ok(near(km, 1112, 2) && near(bearing, 0, 0.01));
  const e = distanceBearing(0, 0, 0, 1); // due east along the equator
  assert.ok(near(e.km, 111.2, 0.2) && near(e.bearing, 90, 0.01));
});

test("visible curtains: geometry decides what is above the horizon", () => {
  const g = new Uint8Array(CELLS);
  const set = (lon: number, lat: number, p: number) => (g[(((lon % 360) + 360) % 360) * LATS + lat + 90] = p);
  set(25, 70, 60); // ~1,100 km north of Helsinki (60°N 25°E): visible, low
  set(25, 78, 90); // ~2,000 km north: below the horizon
  set(25, 55, 2); // under minProb
  const c = visibleCurtains(g, 60, 25);
  assert.equal(c.length, 1);
  assert.equal(c[0].prob, 60);
  assert.ok(near(c[0].azimuth, 0, 0.5) && c[0].high > 5 && c[0].high < 10 && c[0].low < c[0].high);
  // Directly overhead → near-zenith curtain.
  const over = visibleCurtains(g, 70, 25).find((x) => x.prob === 60)!;
  assert.ok(over.high > 85);
});

test("helpers", () => {
  assert.equal(azDiff(10, 350), 20);
  assert.equal(azDiff(350, 10), -20);
  assert.equal(azDiff(180, 0), 180);
  assert.equal(skyStops(-30)[0], "#03050c");
  assert.notEqual(skyStops(-3)[2], skyStops(-30)[2]);
  assert.equal(terminatorScale(1), 1);
  assert.equal(terminatorScale(0.5), 0);
});

import { destination, groundDistanceAt, renderAurora } from "./sky.ts";

test("ray geometry", () => {
  // Straight up: the point at 110 km is directly overhead.
  assert.ok(groundDistanceAt(90, 110) < 0.01);
  // Consistent with apparentElevation: at 1,000 km, 250 km altitude ≈ 9.25°.
  assert.ok(near(groundDistanceAt(9.25, 250), 1000, 10));
  const [la, lo] = destination(60, 25, 0, 1112);
  assert.ok(near(la, 70, 0.05) && near(lo, 25, 0.01));
  const [, lo2] = destination(0, 179.5, 90, 111.2);
  assert.ok(near(lo2, -179.5, 0.01)); // wraps the dateline
});

test("volumetric render puts light where the model has it", () => {
  const g = new Uint8Array(CELLS);
  // A band of 60% at 70°N, every longitude.
  for (let lon = 0; lon < 360; lon++) g[lon * LATS + 70 + 90] = 60;
  const cols = 30;
  const rows = 40;
  // From 60°N looking north the band is ~1,100 km away: light low in the sky only.
  const img = renderAurora(g, 60, 25, 0, 150, 50, cols, rows);
  const rowSum = (r: number) => {
    let s = 0;
    for (let c = 0; c < cols; c++) s += img[(r * cols + c) * 2];
    return s;
  };
  assert.equal(rowSum(0), 0); // 50° elevation: nothing
  assert.ok(rowSum(rows - 3) > 0); // a few degrees up: the band
  // From 70°N the band is overhead: light high in the sky as well.
  const over = renderAurora(g, 70, 25, 0, 150, 50, cols, rows);
  let top = 0;
  for (let c = 0; c < cols; c++) top += over[c * 2];
  assert.ok(top > 0);
  // No model data → completely dark.
  assert.ok(renderAurora(new Uint8Array(CELLS), 70, 25, 0, 150, 50, cols, rows).every((v) => v === 0));
});

test("intensity is a probability mean, not a sum", () => {
  const g = new Uint8Array(CELLS).fill(10); // 10% everywhere
  const img = renderAurora(g, 70, 25, 0, 150, 50, 10, 10);
  for (let i = 0; i < img.length; i += 2) assert.ok(img[i] >= 0.099 && img[i] <= 0.201, `pixel ${i}: ${img[i]}`);
});

import { nearestAurora } from "./sky.ts";

test("nearest aurora cell", () => {
  const g = new Uint8Array(CELLS);
  g[25 * LATS + 70 + 90] = 40; // 70°N 25°E
  g[25 * LATS + 75 + 90] = 80; // farther north, stronger
  const n = nearestAurora(g, 60, 25, 10)!;
  assert.equal(n.lat, 70);
  assert.ok(Math.abs(n.km - 1112) < 3 && n.compass === "N");
  assert.equal(nearestAurora(g, 60, 25, 50)!.lat, 75);
  assert.equal(nearestAurora(new Uint8Array(CELLS), 60, 25, 10), null);
});
