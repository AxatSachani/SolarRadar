// Geometry for the light server-rendered polar map on /now (northern
// hemisphere, edge at 40°N, 0° longitude at the bottom like the share cards).
// The oval is drawn from NOAA's own OVATION cells: for every 2° of longitude,
// the equatorward and poleward edge of the cells at or above a threshold —
// a few KB of SVG instead of ~3,000 one-degree squares.

import { LATS } from "./auroraMap.ts";

export const EDGE_LAT = 40;

export type Edge = { lon: number; lo: number; hi: number };

/** Per-longitude extent (whole degrees) of cells >= threshold between 41°N
 *  and 89°N. Longitudes with no such cell are omitted, never filled in. */
export function ovalEdges(cells: Uint8Array, threshold: number, step = 2): Edge[] {
  const out: Edge[] = [];
  for (let lon = 0; lon < 360; lon += step) {
    let lo = -1;
    let hi = -1;
    for (let lat = EDGE_LAT + 1; lat <= 89; lat++) {
      // A longitude bin counts if any of its 1° columns reaches the threshold.
      let hit = false;
      for (let k = 0; k < step && lon + k < 360; k++) if (cells[(lon + k) * LATS + lat + 90] >= threshold) hit = true;
      if (!hit) continue;
      if (lo < 0) lo = lat;
      hi = lat;
    }
    if (lo >= 0) out.push({ lon, lo, hi });
  }
  return out;
}

/** Polar projection into a disk of radius r centred at (r, r). */
export function polarXY(r: number, lat: number, lon: number): [number, number] {
  const rr = ((90 - lat) / (90 - EDGE_LAT)) * r;
  const th = (lon * Math.PI) / 180;
  return [r + rr * Math.sin(th), r + rr * Math.cos(th)];
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

/** One radial stroke per edge entry (from equatorward to poleward edge, half a
 *  degree beyond each), as a single path for the given stroke. */
export function edgesPath(r: number, edges: Edge[], step = 2): string {
  let d = "";
  for (const e of edges) {
    const mid = e.lon + step / 2 - 0.5;
    const [x1, y1] = polarXY(r, e.lo - 0.5, mid);
    const [x2, y2] = polarXY(r, e.hi + 0.5, mid);
    d += `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`;
  }
  return d;
}

/** Coastlines north of the map edge from our vendored Natural Earth rings
 *  (lon, lat in tenths of a degree), rounded to 0.5 px with repeats dropped. */
export function landPathFromRings(rings: number[][], r: number): string {
  let d = "";
  for (const ring of rings) {
    let north = false;
    for (let i = 1; i < ring.length; i += 2) if (ring[i] > 300) north = true;
    if (!north) continue;
    let prev = "";
    let first = true;
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = polarXY(r, Math.max(ring[i + 1] / 10, EDGE_LAT - 5), ring[i] / 10);
      const p = `${Math.round(x * 2) / 2} ${Math.round(y * 2) / 2}`;
      if (p === prev) continue;
      d += (first ? "M" : "L") + p;
      prev = p;
      first = false;
    }
    if (!first) d += "Z";
  }
  return d;
}
