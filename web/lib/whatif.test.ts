import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeFor, kpLine, reachedAt } from "./whatif.ts";
import { geomagneticLatitude } from "./geomag.ts";

test("what-if Kp line and reach", () => {
  assert.equal(edgeFor(0), 66.5);
  assert.equal(edgeFor(9), 48.5);
  const l5 = kpLine(5, "north");
  assert.ok(l5.length > 150);
  for (const p of l5) assert.ok(Math.abs(geomagneticLatitude(p.lat, p.lon) - 56.5) < 0.6, `${p.lon},${p.lat}`);
  // The line dips further south over North America (magnetic pole offset).
  const at = (lon: number) => l5.find((p) => p.lon === lon)!.lat;
  assert.ok(at(-100) < at(100), `${at(-100)} vs ${at(100)}`);
  // Higher Kp reaches more places, and every place reached at Kp 5 is reached at Kp 7.
  const places = [
    { name: "Tromsø", lat: 69.6, lon: 18.9 },
    { name: "Edinburgh", lat: 55.9, lon: -3.2 },
    { name: "Berlin", lat: 52.5, lon: 13.4 }, // needs ≈ Kp 7.3
    { name: "Munich", lat: 48.1, lon: 11.6 }, // beyond the rule even at Kp 9
  ];
  const r5 = reachedAt(5, places).map((p) => p.name);
  const r9 = reachedAt(9, places).map((p) => p.name);
  assert.ok(r5.includes("Tromsø") && r5.includes("Edinburgh") && !r5.includes("Berlin"), r5.join());
  assert.ok(r9.includes("Berlin") && !r9.includes("Munich"), r9.join());
  assert.equal(reachedAt(9, places)[0].name, "Berlin"); // most equatorward first
  // Southern hemisphere line exists and is south.
  assert.ok(kpLine(6, "south").every((p) => p.lat < 0));
});
