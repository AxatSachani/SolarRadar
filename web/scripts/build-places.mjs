// Builds public/geo/places-v1.json from GeoNames (CC BY 4.0, D-047) for the
// on-device "use my location" name. Run by a maintainer, output committed —
// nothing is fetched at build or run time:
//
//   curl -O https://download.geonames.org/export/dump/cities15000.zip   (unzip it)
//   curl -O https://download.geonames.org/export/dump/admin1CodesASCII.txt
//   curl -O https://download.geonames.org/export/dump/countryInfo.txt
//   node scripts/build-places.mjs cities15000.txt admin1CodesASCII.txt countryInfo.txt public/geo/places-v1.json
//
// Output: { v, source, license, built, a: [admin1 names], c: [country names],
//   p: [name, lat×100, lon×100, admin1 index (-1 = none), country index, size 0–9] … flat }.
// size = floor(log10(population)), used only to prefer a larger town nearby.

import { readFileSync, writeFileSync } from "node:fs";

const [citiesPath, admin1Path, countryPath, outPath] = process.argv.slice(2);
if (!outPath) {
  console.error("usage: node scripts/build-places.mjs cities15000.txt admin1CodesASCII.txt countryInfo.txt out.json");
  process.exit(2);
}

const admin1 = new Map();
for (const line of readFileSync(admin1Path, "utf8").split("\n")) {
  const [code, name] = line.split("\t");
  if (code && name) admin1.set(code, name.trim());
}
const country = new Map();
for (const line of readFileSync(countryPath, "utf8").split("\n")) {
  if (!line || line.startsWith("#")) continue;
  const f = line.split("\t");
  if (f[0]?.length === 2 && f[4]) country.set(f[0], f[4].trim());
}

const aIdx = new Map();
const cIdx = new Map();
const idx = (m, k) => {
  if (!m.has(k)) m.set(k, m.size);
  return m.get(k);
};
const p = [];
let kept = 0;
let skipped = 0;
for (const line of readFileSync(citiesPath, "utf8").split("\n")) {
  if (!line) continue;
  const f = line.split("\t");
  const name = f[1]?.trim();
  const lat = Number(f[4]);
  const lon = Number(f[5]);
  const cc = f[8];
  const pop = Number(f[14]);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !country.has(cc) || name.length > 60) {
    skipped++;
    continue;
  }
  const a = admin1.get(`${cc}.${f[10]}`);
  p.push(
    name,
    Math.round(lat * 100),
    Math.round(lon * 100),
    a ? idx(aIdx, a) : -1,
    idx(cIdx, country.get(cc)),
    pop > 0 ? Math.min(9, Math.floor(Math.log10(pop))) : 0,
  );
  kept++;
}

const out = {
  v: 1,
  source: "GeoNames cities15000 (places with population > 15,000), admin1CodesASCII, countryInfo",
  license: "CC BY 4.0 — https://www.geonames.org",
  built: new Date().toISOString().slice(0, 10),
  a: [...aIdx.keys()],
  c: [...cIdx.keys()],
  p,
};
writeFileSync(outPath, JSON.stringify(out));
console.log(`places: ${kept} kept, ${skipped} skipped, ${out.a.length} regions, ${out.c.length} countries`);
