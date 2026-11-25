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
