// One way to name the selected place everywhere it appears (D-049):
// "Ahmedabad · Gujarat, India · 23°N 73°E".

type P = { lat: number; lon: number; label: string; region?: string };

const hemi = (v: number, pos: string, neg: string) => `${Math.abs(v)}°${v >= 0 ? pos : neg}`;

/** "Ahmedabad" from "Ahmedabad, India" or older "Your location (near 23°N 72°E)". */
export function placeName(p: P): string {
  return p.label.split("(")[0].split(",")[0].trim() || "Selected place";
}

/** "Gujarat, India": the stored region, else what follows the name in the label. */
export function placeRegion(p: P): string {
  if (p.region) return p.region;
  const rest = p.label.split("(")[0].split(",").slice(1).join(",").trim();
  return rest;
}

export const placeCoords = (p: { lat: number; lon: number }) => `${hemi(p.lat, "N", "S")} ${hemi(p.lon, "E", "W")}`;

export function placeLine(p: P): string {
  return [placeName(p), placeRegion(p), placeCoords(p)].filter(Boolean).join(" · ");
}

export const samePlace = (a: { lat: number; lon: number } | null | undefined, b: { lat: number; lon: number } | null | undefined) =>
  !!a && !!b && a.lat === b.lat && a.lon === b.lon;
