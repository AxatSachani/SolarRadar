// Mapping from live readings to the backdrop's visual strength
// (components/Backdrop.tsx). Kept here so the scale is tested.

/** 0..1 visual strength from NOAA hemispheric auroral power: ~14 GW (quiet)
 * → 0.3, ~50 GW → 0.58, ≥150 GW (major storm) → 1. Missing data → 0, so no
 * aurora is drawn rather than a guessed one (§2.1). */
export function auroraStrength(gw: number | null): number {
  if (gw == null || !Number.isFinite(gw) || gw <= 0) return 0;
  return Math.min(1, Math.sqrt(gw / 150));
}
