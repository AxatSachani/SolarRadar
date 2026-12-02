// On-device place names for "use my location" (D-047), from our own copy of
// GeoNames (public/geo/places-v1.json, CC BY 4.0). The file is fetched from
// our site only when someone asks for their location; the position itself is
// never sent anywhere to be looked up.

export type Gazetteer = { v: number; a: string[]; c: string[]; p: (string | number)[] };
export type Town = { name: string; region: string; km: number };

const R = 6371;
const rad = Math.PI / 180;
function km(lat1: number, lon1: number, lat2: number, lon2: number) {
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Within this many km of the nearest town, prefer a bigger one. */
export const PREFER_BIGGER_KM = 15;
/** Farther than this from any listed town: no name. */
export const MAX_TOWN_KM = 100;

/** Nearest listed town; a bigger town only slightly farther away wins. */
export function nearestTown(g: Gazetteer, lat: number, lon: number): Town | null {
  const p = g.p;
  const cand: { i: number; d: number; size: number }[] = [];
  let best = Infinity;
  for (let i = 0; i + 5 < p.length; i += 6) {
    const la = (p[i + 1] as number) / 100;
    const lo = (p[i + 2] as number) / 100;
    if (Math.abs(la - lat) > 2) continue; // cheap prefilter (~220 km)
    const d = km(lat, lon, la, lo);
    if (d > best + PREFER_BIGGER_KM) continue;
    if (d < best) best = d;
    cand.push({ i, d, size: p[i + 5] as number });
  }
  if (!Number.isFinite(best) || best > MAX_TOWN_KM) return null;
  const pick = cand.filter((c) => c.d <= best + PREFER_BIGGER_KM).sort((x, y) => y.size - x.size || x.d - y.d)[0];
  const ai = p[pick.i + 3] as number;
  const country = g.c[p[pick.i + 4] as number] ?? "";
  const admin = ai >= 0 ? g.a[ai] : "";
  const region = admin && admin !== p[pick.i] ? `${admin}, ${country}` : country;
  return { name: p[pick.i] as string, region, km: Math.round(pick.d) };
}

let cache: Promise<Gazetteer | null> | null = null;
/** Loads the place list once per page (cached by the browser for a year). */
export function loadGazetteer(): Promise<Gazetteer | null> {
  cache ??= fetch("/geo/places-v1.json")
    .then((r) => (r.ok ? (r.json() as Promise<Gazetteer>) : null))
    .then((g) => (g && g.v === 1 && Array.isArray(g.p) ? g : null))
    .catch(() => {
      cache = null; // allow a retry later
      return null;
    });
  return cache;
}
