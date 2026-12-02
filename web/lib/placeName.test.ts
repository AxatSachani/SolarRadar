import { test } from "node:test";
import assert from "node:assert/strict";
import { locationNames, nearestNamed, zoneCity } from "./placeName.ts";

const places = [
  { name: "Tromsø", region: "Norway", lat: 69.65, lon: 18.96 },
  { name: "Fairbanks", region: "Alaska", lat: 64.84, lon: -147.72 },
];

test("nearest listed place within 150 km", () => {
  assert.equal(nearestNamed(70, 19, places)?.name, "Tromsø");
  assert.ok((nearestNamed(70, 19, places)?.km ?? 999) < 50);
  assert.equal(nearestNamed(23, 72, places), null); // Ahmedabad area: nothing listed nearby
});

test("time-zone hint and labels", () => {
  assert.equal(zoneCity("Asia/Kolkata"), "Kolkata");
  assert.equal(zoneCity("America/Argentina/Buenos_Aires"), "Buenos Aires");
  assert.equal(zoneCity("UTC"), null);
  assert.equal(zoneCity("Etc/GMT+3"), null);
  assert.deepEqual(locationNames(23, 72, "Asia/Kolkata", null), { label: "Your location", region: "Kolkata time zone" });
  assert.deepEqual(locationNames(70, 19, "Europe/Oslo", { name: "Tromsø", region: "Norway", km: 30 }), { label: "Near Tromsø", region: "Norway" });
  assert.deepEqual(locationNames(70, 19, "Europe/Oslo", { name: "Tromsø", region: "Norway", km: 10 }), { label: "Tromsø", region: "Norway" });
});
