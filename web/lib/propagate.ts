// Time-shift L1 solar wind to its approximate arrival at Earth: each measured
// minute arrives L1_KM / its own measured speed later (same constant as Go's
// physics.L1DistanceKm). Labeled "≈" in the UI: real halo orbits and plasma
// structure change the delay by a few minutes. Pure; unit-tested.

export const L1_KM = 1.5e6;

export type Row = { time: string; speed: number | null; bzGsm: number | null };
export type Arrival = { measured: number; arrives: number; bz: number | null; speed: number };

/** Rows with a speed, shifted to Earth arrival, sorted by arrival time. */
export function propagate(rows: Row[]): Arrival[] {
  const out: Arrival[] = [];
  for (const r of rows) {
    // Only minutes with their own measured speed: no speed is carried over.
    const v = r.speed;
    if (v == null || v <= 0) continue;
    const t = Date.parse(r.time);
    out.push({ measured: t, arrives: t + (L1_KM / v) * 1000, bz: r.bzGsm, speed: v });
  }
  return out.sort((a, b) => a.arrives - b.arrives);
}

/** Summary of what is still in transit at time `now`. */
export function inTransit(arr: Arrival[], now: number) {
  const coming = arr.filter((a) => a.arrives > now);
  const bzs = coming.map((a) => a.bz).filter((b): b is number => b != null);
  const lastArrival = coming.length ? coming[coming.length - 1].arrives : null;
  // First upcoming moment when Bz turns ≤ −5 nT (sustained-south candidates).
  const firstSouth = coming.find((a) => a.bz != null && a.bz <= -5) ?? null;
  return {
    count: coming.length,
    horizonMin: lastArrival ? Math.round((lastArrival - now) / 60_000) : 0,
    minBz: bzs.length ? Math.min(...bzs) : null,
    southShare: bzs.length ? bzs.filter((b) => b < 0).length / bzs.length : null,
    firstSouth,
  };
}
