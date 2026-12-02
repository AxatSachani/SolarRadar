import { test } from "node:test";
import assert from "node:assert/strict";
import { CELLS, LATS } from "./auroraMap.ts";
import { ovalEdges, polarXY, edgesPath, landPathFromRings } from "./nowMap.ts";

const set = (g: Uint8Array, lon: number, lat: number, p: number) => (g[lon * LATS + lat + 90] = p);

test("oval edges follow the model cells and skip longitudes without any", () => {
  const g = new Uint8Array(CELLS);
  for (let lat = 63; lat <= 70; lat++) set(g, 10, lat, 20);
  set(g, 11, 61, 12); // same 2° bin, further south
  set(g, 200, 66, 6); // below a 10% threshold
  const e10 = ovalEdges(g, 10);
  assert.deepEqual(e10, [{ lon: 10, lo: 61, hi: 70 }]);
  const e5 = ovalEdges(g, 5);
  assert.equal(e5.length, 2);
  assert.deepEqual(e5[1], { lon: 200, lo: 66, hi: 66 });
  assert.deepEqual(ovalEdges(new Uint8Array(CELLS), 5), []);
});

test("polar projection: pole at the centre, 40°N on the rim, 0° at the bottom", () => {
  assert.deepEqual(polarXY(100, 90, 0), [100, 100]);
  const [x, y] = polarXY(100, 40, 0);
  assert.ok(Math.abs(x - 100) < 1e-9 && Math.abs(y - 200) < 1e-9);
  const [x2] = polarXY(100, 40, 90);
  assert.ok(Math.abs(x2 - 200) < 1e-9);
});

test("paths are compact and well formed", () => {
  const d = edgesPath(100, [{ lon: 0, lo: 60, hi: 70 }]);
  assert.match(d, /^M[\d.]+ [\d.]+L[\d.]+ [\d.]+$/);
  // A northern ring (lat > 30°) is kept, a southern one dropped.
  const land = landPathFromRings(
    [
      [0, 600, 100, 600, 100, 650],
      [0, -600, 10, -610],
    ],
    100,
  );
  assert.match(land, /^M.*Z$/);
  assert.equal(land.split("M").length - 1, 1);
});
