import { test } from "node:test";
import assert from "node:assert/strict";
import { lookTarget, compass16, turn } from "./compass.ts";

test("where to look", () => {
  assert.equal(compass16(0), "N");
  assert.equal(compass16(292), "WNW");
  assert.equal(compass16(359), "N");
  // 2000 km away: the top of a 250 km curtain is below the horizon.
  const far = lookTarget({ km: 2070, bearing: 292 }, 69.65, 18.96);
  assert.equal(far.compass, "WNW");
  assert.ok(far.topElev! < 0, String(far.topElev));
  // 500 km away: clearly above the horizon (~20°).
  const near = lookTarget({ km: 500, bearing: 350 }, 64.8, -147.7);
  assert.ok(near.topElev! > 15 && near.topElev! < 30, String(near.topElev));
  assert.equal(lookTarget({ km: 20, bearing: 10 }, 70, 19).compass, "overhead");
  // No cell: toward the geomagnetic pole — NW from Europe, NE from Alaska, S-ish from Hobart.
  assert.equal(lookTarget(null, 56, -3).kind, "pole");
  assert.ok(["NW", "NNW", "WNW"].includes(lookTarget(null, 56, -3).compass), lookTarget(null, 56, -3).compass);
  assert.ok(["NE", "NNE", "N", "ENE"].includes(lookTarget(null, 64.8, -147.7).compass), lookTarget(null, 64.8, -147.7).compass);
  assert.ok(["S", "SSE", "SSW", "SE", "SW"].includes(lookTarget(null, -42.9, 147.3).compass), lookTarget(null, -42.9, 147.3).compass);
  assert.equal(turn(350, 10), 20);
  assert.equal(turn(10, 350), -20);
});
