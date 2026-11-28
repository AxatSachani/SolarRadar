// One definition of "the best night", shared by the hero and the planner so
// they can never point at different nights.
import type { Night } from "./types";

const RANK: Record<string, number> = { good: 4, possible: 3, camera: 2, unlikely: 1, daylight: 0 };

/** Index of the best night, or -1 when no night has a dark bin.
 *  Rule (shared with the hour strip's "best hour"): highest activity level of
 *  its best dark bin, then — when cloud forecasts are given — fewest clouds
 *  while dark (a night with no cloud forecast never wins on clouds), then the
 *  higher Kp. Used by the planner, Explore cards, Tonight's link and city pages,
 *  so they can never point at different nights. */
export function bestNightIndex(nights: Night[], cloudsByNight?: Record<string, number | null> | null): number {
  let bi = -1;
  const cl = (n: Night) => cloudsByNight?.[n.date] ?? null;
  nights.forEach((n, i) => {
    if (!n.best) return;
    if (bi < 0) {
      bi = i;
      return;
    }
    const b = nights[bi];
    const dl = RANK[n.best.level] - RANK[b.best!.level];
    if (dl !== 0) {
      if (dl > 0) bi = i;
      return;
    }
    const cn = cl(n);
    const cb = cl(b);
    if (cn != null && cb != null && Math.abs(cn - cb) >= 5) {
      if (cn < cb) bi = i;
      return;
    }
    if (cn != null && cb == null) {
      bi = i;
      return;
    }
    if (cn == null && cb != null) return;
    if (n.best.kp > b.best!.kp) bi = i;
  });
  return bi;
}

export const levelRank = (l: string) => RANK[l] ?? 0;

/** Nights whose darkness hasn't ended yet (polar-day nights are kept).
 *  The API already drops finished nights, but pages and cards reuse an
 *  outlook for minutes (ISR / fetch cache); near dawn a cached copy can still
 *  lead with the night that just ended. Everything that treats nights[0] as
 *  "tonight" goes through this, so call, strip, planner and cards agree. */
export function freshNights(nights: Night[], nowMs: number): Night[] {
  return nights.filter((n) => n.noDarkness || (n.darkEnd != null && Date.parse(n.darkEnd) > nowMs));
}
