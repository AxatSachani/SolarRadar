import { test } from "node:test";
import assert from "node:assert/strict";
import { placeLine, placeName, placeRegion, samePlace } from "./placeLabel.ts";

test("one place line everywhere", () => {
  assert.equal(placeLine({ lat: 23, lon: 73, label: "Ahmedabad", region: "Gujarat, India" }), "Ahmedabad · Gujarat, India · 23°N 73°E");
  assert.equal(placeLine({ lat: 66, lon: 26, label: "Rovaniemi, Finland" }), "Rovaniemi · Finland · 66°N 26°E");
  assert.equal(placeLine({ lat: -43, lon: 147, label: "Hobart, Tasmania, Australia" }), "Hobart · Tasmania, Australia · 43°S 147°E");
  assert.equal(placeName({ lat: 23, lon: 72, label: "Your location (near 23°N 72°E)" }), "Your location");
  assert.equal(placeRegion({ lat: 23, lon: 72, label: "Your location (near 23°N 72°E)" }), "");
  assert.ok(samePlace({ lat: 1, lon: 2 }, { lat: 1, lon: 2 }) && !samePlace(null, { lat: 1, lon: 2 }));
});
