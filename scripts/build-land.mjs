#!/usr/bin/env node
// Packs Natural Earth 1:110m land polygons (public domain) into the compact
// file the aurora map draws: web/public/geo/land-110m.v1.json.
//
// Usage (see SOURCES.md for the exact source URL and version):
//   curl -sSfLo /tmp/ne/ne_110m_land.geojson \
//     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_land.geojson
//   node scripts/build-land.mjs /tmp/ne/ne_110m_land.geojson
//
// Output: { source, rings: [[lon10, lat10, lon10, lat10, ...], ...] } where
// coordinates are integers in tenths of a degree. 0.1° (~11 km) is finer than
// the 1:110m source detail, so nothing visible is lost. Bump the file's version
// (v1 -> v2) whenever the content changes: it is served with an immutable cache.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/build-land.mjs <ne_110m_land.geojson>");
  process.exit(1);
}
const gj = JSON.parse(readFileSync(src, "utf8"));
if (gj.type !== "FeatureCollection") throw new Error("expected a GeoJSON FeatureCollection");

const rings = [];
for (const f of gj.features) {
  const g = f.geometry;
  const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  for (const poly of polys) {
    for (const ring of poly) {
      const flat = [];
      let px = NaN;
      let py = NaN;
      for (const [lon, lat] of ring) {
        if (!(lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90)) throw new Error(`bad coord ${lon},${lat}`);
        const x = Math.round(lon * 10);
        const y = Math.round(lat * 10);
        if (x === px && y === py) continue; // drop points that collapse at 0.1°
        flat.push(x, y);
        px = x;
        py = y;
      }
      if (flat.length >= 6) rings.push(flat);
    }
  }
}

const out = {
  source: "Natural Earth 1:110m land v5.1.2 (public domain), naturalearthdata.com",
  units: "tenths of a degree, [lon, lat, lon, lat, ...] per ring",
  rings,
};
const dest = join(dirname(fileURLToPath(import.meta.url)), "../web/public/geo/land-110m.v1.json");
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(out));
console.log(`wrote ${dest}: ${rings.length} rings, ${rings.reduce((n, r) => n + r.length / 2, 0)} points`);
