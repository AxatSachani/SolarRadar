import { test } from "node:test";
import assert from "node:assert/strict";
import { CITIES, citiesBySlug, nearby } from "./cities.ts";

test("city list is well-formed", () => {
  assert.equal(citiesBySlug.size, CITIES.length, "slugs must be unique");
  for (const c of CITIES) {
    assert.match(c.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, c.name);
    assert.ok(c.lat >= -90 && c.lat <= 90 && c.lon >= -180 && c.lon <= 180, c.name);
    // Every zone must be one the runtime knows (a bad zone would show wrong times).
    assert.doesNotThrow(() => new Intl.DateTimeFormat("en", { timeZone: c.tz }), `${c.name}: ${c.tz}`);
  }
  assert.ok(citiesBySlug.get("tromso") && citiesBySlug.get("reykjavik") && citiesBySlug.get("utqiagvik"));
});

test("nearby is geographic", () => {
  const names = nearby(citiesBySlug.get("tromso")!, 3).map((c) => c.name);
  assert.ok(names.includes("Narvik") || names.includes("Abisko"), names.join(","));
  assert.ok(!names.includes("Tromsø"));
});
