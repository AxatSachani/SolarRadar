"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Charts draw in real CSS pixels: the SVG viewBox width follows the element's
// rendered width, so axis text and line widths stay the size the CSS says on a
// phone and on a 1500 px desktop panel alike (a fixed 720-wide viewBox was
// stretched ~2× on wide screens and shrunk ~½ on phones).

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Snap to 8 px steps so small layout jitter doesn't re-render the chart. */
export function snapWidth(px: number, min = 280, max = 1600): number {
  if (!Number.isFinite(px) || px <= 0) return 0;
  return Math.max(min, Math.min(max, Math.round(px / 8) * 8));
}

export function useMeasuredWidth<T extends Element>(fallback = 720) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const s = snapWidth(el.getBoundingClientRect().width);
      if (s) setW((p) => (p === s ? p : s));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}
