// Starting-point camera settings for aurora, from tonight's conditions.
// Standard practice: wide aperture, ISO 800–3200, 2–15 s; shorter exposures
// for bright, fast aurora (to keep ray structure), one stop less ISO under a
// bright Moon. Pure; unit-tested. Labeled in the UI as a starting point.

export type CameraAdvice = { iso: number; seconds: number; aperture: string; phone: string; note: string };

export function cameraAdvice(probability: number, moonIllum: number, moonUp: boolean, dark: boolean): CameraAdvice {
  const strong = probability >= 50;
  const moderate = probability >= 20;
  let iso = strong ? 800 : moderate ? 1600 : 3200;
  let seconds = strong ? 3 : moderate ? 6 : 12;
  const brightMoon = moonUp && moonIllum >= 0.5;
  if (brightMoon) iso = Math.max(400, iso / 2);
  if (!dark) seconds = Math.min(seconds, 4);
  const phone = strong
    ? "Night mode, 3–5 s, phone braced or on a tripod."
    : "Night mode at its longest setting (often 10–30 s on a tripod); turn off the flash.";
  const note = !dark
    ? "Twilight: shorter exposures, or the sky will wash out."
    : brightMoon
      ? "Bright Moon: one stop less ISO; keep the Moon out of frame or behind you."
      : strong
        ? "Bright aurora moves fast: short exposures keep the rays sharp."
        : "Faint aurora: a camera sees colour your eyes can't. Shoot toward the poleward horizon.";
  return { iso, seconds, aperture: "f/2.8 or wider, manual focus at infinity", phone, note };
}

// ---- where and when to point it (D-044) ----

/** Smallest angle between two bearings, 0..180. */
const gap = (a: number, b: number) => Math.abs(((((b - a) % 360) + 540) % 360) - 180);

export type ShotPlan = {
  /** e.g. "Point N, low: the top of the glow is about 8° up" */
  point: string;
  /** Moon above the horizon within 60° of where you point, and ≥ 30 % lit. */
  moonInFrame: boolean;
  moonText: string | null;
  /** Kp ≥ 5 or very strong overhead: rays move fast. */
  fast: boolean;
  seconds: number;
  whiteBalance: string;
};

export function shotPlan(
  base: CameraAdvice,
  look: { kind: "aurora" | "pole"; bearing: number; compass: string; topElev: number | null },
  moon: { altitude: number; azimuth: number; illumination: number },
  kp: number | null,
): ShotPlan {
  const fast = (kp ?? 0) >= 5 || base.iso <= 800;
  const seconds = fast ? Math.min(base.seconds, 3) : base.seconds;
  const point =
    look.compass === "overhead"
      ? "Overhead: point up, a wide lens straight at the sky"
      : look.kind === "pole"
        ? `Point ${look.compass}, toward the poleward horizon (no aurora cell nearby yet)`
        : look.topElev != null && look.topElev < 0
          ? `Point ${look.compass}: the nearest aurora is below your horizon from here right now; that is where it would rise first`
          : look.topElev != null && look.topElev < 10
            ? `Point ${look.compass}, low: the top of the glow is about ${Math.max(0, Math.round(look.topElev))}° up`
            : `Point ${look.compass}${look.topElev != null ? `, up to about ${Math.round(look.topElev)}° high` : ""}`;
  const up = moon.altitude > 0;
  const moonInFrame = up && moon.illumination >= 0.3 && gap(look.bearing, moon.azimuth) < 60;
  const moonText = !up
    ? "Moon below the horizon"
    : moonInFrame
      ? `Moon ${Math.round(moon.illumination * 100)}% lit in your frame (${Math.round(moon.altitude)}° up): frame it out or put a foreground in front of it`
      : `Moon ${Math.round(moon.illumination * 100)}% lit, away from where you point`;
  return { point, moonInFrame, moonText, fast, seconds, whiteBalance: "3500–4000 K (or auto, then adjust)" };
}
