// Port of ingest/internal/aurora/geomag.go (keep in sync; D-012). Pure.

export const DIPOLE_POLE_LAT = 80.8;
export const DIPOLE_POLE_LON = -72.7;
export const OVAL_EDGE_AT_KP0 = 66.5;
export const OVAL_EDGE_PER_KP = 2;

const rad = (d: number) => (d * Math.PI) / 180;

export function geomagneticLatitude(lat: number, lon: number): number {
  const s =
    Math.sin(rad(lat)) * Math.sin(rad(DIPOLE_POLE_LAT)) +
    Math.cos(rad(lat)) * Math.cos(rad(DIPOLE_POLE_LAT)) * Math.cos(rad(lon - DIPOLE_POLE_LON));
  return (Math.asin(Math.max(-1, Math.min(1, s))) * 180) / Math.PI;
}

/** Kp at which the oval edge reaches |Λ| (nearest third); reachable=false beyond Kp 9. */
export function kpNeeded(geomagLat: number): { kp: number; reachable: boolean } {
  const k = (OVAL_EDGE_AT_KP0 - Math.abs(geomagLat)) / OVAL_EDGE_PER_KP;
  if (k <= 0) return { kp: 0, reachable: true };
  if (k > 9) return { kp: 9, reachable: false };
  return { kp: Math.round(k * 3) / 3, reachable: true };
}
