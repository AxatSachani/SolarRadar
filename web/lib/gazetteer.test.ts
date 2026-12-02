import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_TOWN_KM, nearestTown, type Gazetteer } from "./gazetteer.ts";

// The real committed file (GeoNames cities15000, built by scripts/build-places.mjs).
const g = JSON.parse(readFileSync(new URL("../public/geo/places-v1.json", import.meta.url), "utf8")) as Gazetteer;

test("the committed place list is the full GeoNames extract", () => {
  assert.equal(g.v, 1);
  assert.ok(g.p.length / 6 > 30000, `only ${g.p.length / 6} places`);
  assert.equal(g.p.length % 6, 0);
});

test("real towns resolve with state and country", () => {
  const ahd = nearestTown(g, 23.03, 72.58)!;
  assert.equal(ahd.name, "Ahmedabad");
  assert.equal(ahd.region, "Gujarat, India");
  assert.ok(ahd.km < 10);
  const tro = nearestTown(g, 69.65, 18.96)!;
  assert.equal(tro.name, "Tromsø");
  assert.match(tro.region, /Norway$/);
  assert.equal(nearestTown(g, 51.507, -0.128)?.name, "London");
  assert.match(nearestTown(g, 64.84, -147.72)?.region ?? "", /Alaska, United States/);
});

test("a big town just a little farther wins over a small one; open ocean has no name", () => {
  // Bopal (a suburb, ~15 km west of central Ahmedabad) still reads as Ahmedabad.
  assert.equal(nearestTown(g, 23.03, 72.47)?.name, "Ahmedabad");
  assert.equal(nearestTown(g, 0, -140), null); // mid-Pacific
  assert.ok(MAX_TOWN_KM <= 100);
});
