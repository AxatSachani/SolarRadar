import type { Place } from "./types";

// Quick picks for people who don't want to share their location.
// Coordinates are whole degrees (D-006). Slice 4 turns these into /aurora/<city> pages.
export const PLACES: Place[] = [
  { label: "Tromsø, Norway", lat: 70, lon: 19 },
  { label: "Fairbanks, Alaska", lat: 65, lon: -148 },
  { label: "Reykjavík, Iceland", lat: 64, lon: -22 },
  { label: "Rovaniemi, Finland", lat: 66, lon: 26 },
  { label: "Yellowknife, Canada", lat: 62, lon: -114 },
  { label: "Helsinki, Finland", lat: 60, lon: 25 },
  { label: "Stockholm, Sweden", lat: 59, lon: 18 },
  { label: "Edinburgh, Scotland", lat: 56, lon: -3 },
  { label: "Calgary, Canada", lat: 51, lon: -114 },
  { label: "London, England", lat: 52, lon: 0 },
  { label: "Minneapolis, USA", lat: 45, lon: -93 },
  { label: "Seattle, USA", lat: 48, lon: -122 },
  { label: "Hobart, Tasmania", lat: -43, lon: 147 },
  { label: "Queenstown, New Zealand", lat: -45, lon: 169 },
  { label: "Leh, Ladakh (India)", lat: 34, lon: 78 },
];
