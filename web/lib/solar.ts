// Solar-disk geometry for placing NOAA active regions on SDO images. Pure.

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Heliographic latitude of the disk centre, B0 (deg), low-precision (Meeus ch. 29). */
export function b0Angle(t: Date): number {
  const jd = t.getTime() / 86400e3 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = rad((357.528 + 0.9856003 * n) % 360);
  const lambda = L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g); // Sun's ecliptic longitude
  const K = 73.6667 + (1.3958333 * (jd - 2396758)) / 36525; // longitude of the ascending node
  const I = 7.25;
  return deg(Math.asin(Math.sin(rad(lambda - K)) * Math.sin(rad(I))));
}

/** Disk position (x right = west, y up = north) in units of the solar radius,
 *  or null when the point is on the far side. */
export function diskXY(latDeg: number, lonFromCM: number, b0: number): { x: number; y: number } | null {
  const B = rad(latDeg);
  const L = rad(lonFromCM);
  const B0 = rad(b0);
  const z = Math.sin(B) * Math.sin(B0) + Math.cos(B) * Math.cos(B0) * Math.cos(L);
  if (z < 0) return null;
  return {
    x: Math.cos(B) * Math.sin(L),
    y: Math.sin(B) * Math.cos(B0) - Math.cos(B) * Math.sin(B0) * Math.cos(L),
  };
}
