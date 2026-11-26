// One definition of "the best night", shared by the hero and the planner so
// they can never point at different nights.
import type { Night } from "./types";

const RANK: Record<string, number> = { good: 4, possible: 3, camera: 2, unlikely: 1, daylight: 0 };

/** Index of the best night (by level of its best dark bin, then that bin's
 *  Kp), or -1 when no night has a dark bin. */
export function bestNightIndex(nights: Night[]): number {
  let bi = -1;
  nights.forEach((n, i) => {
    if (!n.best) return;
    const b = bi >= 0 ? nights[bi].best! : null;
    if (!b || RANK[n.best.level] > RANK[b.level] || (RANK[n.best.level] === RANK[b.level] && n.best.kp > b.kp)) bi = i;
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
