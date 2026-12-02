import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CELLS,
  LATS,
  activityAt,
  bandOf,
  decodeGrid,
  normLon,
  peakCell,
  probAt,
  project,
  skyAt,
  sunAt,
  unproject,
  viewLine,
  type Projection,
} from "./auroraMap.ts";

// The REAL OVATION payload the Go parser tests use (fixture, not runtime data).
const fixture = JSON.parse(readFileSync(new URL("../../ingest/internal/parse/testdata/ovation.json", import.meta.url), "utf8")) as {
  "Forecast Time": string;
  coordinates: [number, number, number][];
};
const real = new Uint8Array(CELLS);
for (const [lon, lat, p] of fixture.coordinates) real[lon * LATS + (lat + 90)] = p;
const forecast = new Date(fixture["Forecast Time"]);

// Golden values printed by Go's aurora.Evaluate + SunElevation on the same
// fixture at its forecast time (2026-11-25T18:51Z). If either side changes,
// this test catches the drift.
const golden = [
  { lat: 65, lon: -148, overhead: 0, horizon: 4, activity: "unlikely", sun: -1.672 },
  { lat: 69, lon: 19, overhead: 7, horizon: 8, activity: "low", sun: -31.6235 },
  { lat: 70, lon: 20, overhead: 8, horizon: 8, activity: "low", sun: -31.4862 },
  { lat: 60, lon: 25, overhead: 0, horizon: 3, activity: "unlikely", sun: -37.9319 },
  { lat: 62, lon: -114, overhead: 0, horizon: 5, activity: "unlikely", sun: 6.9005 },
  { lat: 64, lon: -22, overhead: 1, horizon: 5, activity: "unlikely", sun: -16.0818 },
  { lat: 66, lon: 26, overhead: 4, horizon: 9, activity: "unlikely", sun: -35.4117 },
  { lat: 23, lon: 73, overhead: 0, horizon: 0, activity: "unlikely", sun: -87.6551 },
  { lat: -43, lon: 147, overhead: 0, horizon: 0, activity: "unlikely", sun: 2.4517 },
  { lat: -66, lon: 140, overhead: 2, horizon: 2, activity: "unlikely", sun: 9.8168 },
  { lat: 75, lon: -90, overhead: 1, horizon: 0, activity: "unlikely", sun: -6.3911 },
  { lat: 67, lon: 179, overhead: 1, horizon: 4, activity: "unlikely", sun: -13.4882 },
  { lat: 68, lon: -179, overhead: 1, horizon: 4, activity: "unlikely", sun: -13.1659 },
];

test("activity matches the Go verdict on the real fixture", () => {
  for (const g of golden) {
    const a = activityAt(real, g.lat, g.lon);
    assert.deepEqual(
      { overhead: a.overhead, horizon: a.horizon, activity: a.activity },
      { overhead: g.overhead, horizon: g.horizon, activity: g.activity },
      `${g.lat},${g.lon}`,
    );
  }
});

test("sun elevation matches the Go implementation", () => {
  const sun = sunAt(forecast);
  for (const g of golden) assert.ok(Math.abs(sun.elevation(g.lat, g.lon) - g.sun) < 0.01, `${g.lat},${g.lon}`);
  // Subsolar point really has the Sun overhead (elevation ≈ 90°).
  assert.ok(sun.elevation(sun.declination, sun.subsolarLon) > 89.9);
  assert.equal(skyAt(-13), "dark");
  assert.equal(skyAt(-8), "twilight");
  assert.equal(skyAt(-6), "bright");
});

function gridWith(cells: [lon: number, lat: number, p: number][]) {
  const g = new Uint8Array(CELLS);
  for (const [lon, lat, p] of cells) g[(((lon % 360) + 360) % 360) * LATS + (lat + 90)] = p;
  return g;
}

test("verdict thresholds (mirrors Go TestVerdictLevels)", () => {
  assert.equal(activityAt(gridWith([[-148, 65, 50]]), 65, -148).activity, "likely");
  assert.equal(activityAt(gridWith([[-148, 65, 20]]), 65, -148).activity, "possible");
  assert.equal(activityAt(gridWith([[-148, 70, 30]]), 65, -148).activity, "possible"); // 5° poleward
  assert.equal(activityAt(gridWith([[-148, 71, 90]]), 65, -148).activity, "unlikely"); // 6° is too far
  assert.equal(activityAt(gridWith([[-146, 66, 10]]), 65, -148).activity, "low"); // ±2° lon
  assert.equal(activityAt(gridWith([[-148, 60, 90]]), 65, -148).activity, "unlikely"); // equatorward ignored
  assert.equal(activityAt(gridWith([[147, -46, 35]]), -43, 147).activity, "possible"); // south looks south
  assert.equal(activityAt(gridWith([[-179, 66, 40]]), 64, 179).activity, "possible"); // dateline wrap
});

test("view line: most equatorward latitude with at least a low chance", () => {
  const g = gridWith([
    [10, 60, 10],
    [10, 70, 60],
  ]);
  const line = viewLine(g, "north");
  assert.equal(line.length, 360);
  // Horizon reach is 5°: the 10% cell at 60° counts from 55°.
  assert.equal(line.find((p) => p.lon === 10)?.lat, 55);
  assert.equal(line.find((p) => p.lon === 12)?.lat, 55); // ±2° longitude
  assert.equal(line.find((p) => p.lon === 13)?.lat, null); // 3° away from both cells
  // Where both cells reach, the equatorward one wins.
  const g2 = gridWith([[10, 70, 60]]);
  assert.equal(viewLine(g2, "north").find((p) => p.lon === 10)?.lat, 65);
  assert.equal(viewLine(gridWith([[100, -62, 30]]), "south").find((p) => p.lon === 100)?.lat, -57);
});

test("projection round-trips and orients like the sky", () => {
  for (const hemisphere of ["north", "south"] as const) {
    const p: Projection = { hemisphere, rotation: 20, edgeLat: 30, cx: 300, cy: 300, radius: 280 };
    for (const [lon, lat] of [
      [20, 70],
      [-100, 45],
      [179, 80],
      [-179, 35],
    ]) {
      const la = hemisphere === "north" ? lat : -lat;
      const [x, y] = project(p, lon, la);
      const back = unproject(p, x, y)!;
      assert.ok(Math.abs(back.lat - la) < 1e-9 && Math.abs(normLon(back.lon - lon)) < 1e-9, `${hemisphere} ${lon},${la}`);
    }
    // Pole at the center; rotation longitude straight below it.
    assert.deepEqual(project(p, 0, hemisphere === "north" ? 90 : -90), [300, 300]);
    const [bx, by] = project(p, 20, hemisphere === "north" ? 60 : -60);
    assert.ok(Math.abs(bx - 300) < 1e-9 && by > 300);
    // Facing the pole from the bottom, east is to the right in the north, left in the south.
    const [ex] = project(p, 110, hemisphere === "north" ? 60 : -60);
    assert.ok(hemisphere === "north" ? ex > 300 : ex < 300);
    assert.equal(unproject(p, 300, 300 + 281), null);
  }
});

test("decodeGrid refuses a grid of the wrong size", () => {
  const ok = Buffer.from(real).toString("base64");
  assert.deepEqual(decodeGrid(ok), real);
  assert.throws(() => decodeGrid(Buffer.from(real.subarray(1)).toString("base64")));
});

test("bands and peak", () => {
  assert.deepEqual([4, 5, 10, 20, 49, 50, 100].map(bandOf), [-1, 3, 2, 1, 1, 0, 0]);
  const pk = peakCell(
    gridWith([
      [200, 67, 42],
      [10, -70, 90],
    ]),
    "north",
  );
  assert.deepEqual(pk, { prob: 42, lat: 67, lon: -160 });
  assert.equal(probAt(real, 360 + 19, 69), probAt(real, 19, 69));
});

import { globeProject, globeUnproject, type Globe } from "./auroraMap.ts";

test("globe projection round-trips and hides the far side", () => {
  const g: Globe = { lat0: 55, lon0: -20, cx: 300, cy: 300, radius: 280 };
  for (const [lon, lat] of [
    [-20, 55],
    [10, 70],
    [-60, 40],
    [100, 85],
    [170, 60],
  ]) {
    const p = globeProject(g, lon, lat);
    if (!p) continue;
    const back = globeUnproject(g, p[0], p[1])!;
    assert.ok(Math.abs(back.lat - lat) < 1e-6 && Math.abs(normLon(back.lon - lon)) < 1e-6, `${lon},${lat}`);
  }
  assert.deepEqual(globeProject(g, -20, 55), [300, 300]); // centre
  assert.equal(globeProject(g, 160, -55), null); // antipode: far side
  assert.equal(globeUnproject(g, 300, 300 + 281), null);
  // North is up: a point north of centre on the same meridian is above it.
  assert.ok(globeProject(g, -20, 65)![1] < 300);
});
