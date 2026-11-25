// NOAA space weather scales from live measurements, using NOAA's published
// thresholds. Impact text is our plain-language summary of NOAA's scale tables.

/** R-scale (radio blackout) from GOES 0.1–0.8 nm flux: M1, M5, X1, X10, X20. */
export function rScale(flux: number): number {
  return flux >= 2e-3 ? 5 : flux >= 1e-3 ? 4 : flux >= 1e-4 ? 3 : flux >= 5e-5 ? 2 : flux >= 1e-5 ? 1 : 0;
}

export const IMPACTS: Record<"R" | "S" | "G", { name: string; who: string; levels: string[] }> = {
  R: {
    name: "Radio blackouts",
    who: "HF radio on the sunlit side of Earth (aviation, maritime, amateur radio)",
    levels: [
      "No flare effects on radio.",
      "Minor: brief, weak degradation of HF radio on the sunlit side.",
      "Moderate: limited HF blackouts on the sunlit side for tens of minutes.",
      "Strong: wide-area HF blackout for about an hour; low-frequency navigation degraded.",
      "Severe: HF blackout over most of the sunlit side for one to two hours.",
      "Extreme: complete HF blackout on the sunlit side for hours; navigation errors.",
    ],
  },
  S: {
    name: "Radiation storms",
    who: "Astronauts, polar flights, satellites, HF radio through the polar caps",
    levels: [
      "Background energetic-particle levels.",
      "Minor: small effects on HF radio through the polar regions.",
      "Moderate: slightly raised radiation exposure on high-latitude flights; infrequent satellite upsets.",
      "Strong: radiation hazard for spacewalks; satellite anomalies; polar HF degraded.",
      "Severe: elevated risk for polar flights; star-tracker and satellite problems.",
      "Extreme: high radiation hazard; satellites may be rendered useless; complete polar HF blackout.",
    ],
  },
  G: {
    name: "Geomagnetic storms",
    who: "Power grids, satellites and GPS — and where the aurora reaches",
    levels: [
      "Quiet: aurora stays near the poles.",
      "Minor (Kp 5): weak power-grid fluctuations; aurora down to ~60° magnetic latitude (northern Scotland, Maine).",
      "Moderate (Kp 6): high-latitude grids may alarm; aurora to ~55° (most of Scotland, Washington, Michigan).",
      "Strong (Kp 7): voltage corrections, satellite drag, intermittent GPS problems; aurora to ~50° (England, Illinois).",
      "Severe (Kp 8): widespread voltage control problems; aurora to ~45° (France, Alabama).",
      "Extreme (Kp 9): possible grid collapse; aurora to ~40° or lower (Spain, Texas).",
    ],
  },
};
