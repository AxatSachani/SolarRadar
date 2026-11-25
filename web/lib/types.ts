// Mirrors the Go API (ingest/internal/api). Contract documented in SPEC.md.
// If you change a Go response struct, change this file in the same commit.

export type FeedStatus = "fresh" | "stale" | "down";

export interface FeedView {
  status: FeedStatus;
  dataTime: string | null;
  ageSeconds: number | null;
}

export type KpKind = "observed" | "estimated" | "predicted";

export interface KpPoint {
  time: string; // bin start for 3-hour values
  kp: number;
  kind: KpKind;
  noaaScale?: string;
  binMinutes: number;
}

export interface ScaleDay {
  offset: number; // -1 yesterday, 0 now, 1..3 forecast days
  time: string;
  r?: number;
  s?: number;
  g?: number;
  gText?: string;
  rMinorProb?: number;
  rMajorProb?: number;
  sProb?: number;
}

export interface Alert {
  id: string;
  issued: string;
  kind: "WATCH" | "WARNING" | "ALERT" | "SUMMARY" | "CANCEL" | "OTHER";
  title: string;
  message: string;
}

export interface FlareStatus {
  time: string;
  satellite: number;
  currentClass: string;
  latestEvent?: { begin: string; peak?: string; end?: string; maxClass: string };
}

export interface SunNow {
  band: string;
  label: string;
  description: string;
  status: FeedStatus;
  time: string | null;
  url: string; // relative to the API root, e.g. /v1/sun/0193.jpg?t=…
}

export interface NowResponse {
  generatedAt: string;
  kp: FeedView & { latest: KpPoint | null };
  kpEstimate: FeedView & { latest: KpPoint | null };
  kpOutlook: FeedView & { max24h: KpPoint | null };
  solarWind: {
    plasma: FeedView;
    mag: FeedView;
    speed: number | null;
    density: number | null;
    plasmaTime: string | null;
    bt: number | null;
    bzGsm: number | null;
    magTime: string | null;
    spacecraft?: string;
  };
  xray: FeedView & {
    class?: string;
    flux: number | null;
    time: string | null;
    satellite?: number;
    flaresFeed: FeedView;
    latestFlare: FlareStatus | null;
  };
  scales: FeedView & { days: ScaleDay[] | null };
  alerts: FeedView & { items: Alert[] };
  aurora: FeedView; // OVATION model health
  sun: SunNow[];
  attribution: string[];
}

export interface KpResponse {
  observed: FeedView & { points: KpPoint[] };
  forecast: FeedView & { points: KpPoint[] };
  estimated: FeedView & { points: KpPoint[] };
}

export interface WindRow {
  time: string;
  speed: number | null;
  density: number | null;
  bt: number | null;
  bzGsm: number | null;
}

export interface SolarWindResponse {
  hours: number;
  plasma: FeedView;
  mag: FeedView;
  spacecraft: string[] | null;
  points: WindRow[];
}

export type Level = "likely" | "possible" | "low" | "unlikely" | "not_now";
export type Sky = "dark" | "twilight" | "bright";

export interface Verdict {
  lat: number;
  lon: number;
  hemisphere: "north" | "south";
  overheadProbability: number;
  horizonProbability: number;
  activity: Level;
  where: "overhead" | "horizon" | "none";
  sky: Sky;
  sunElevation: number;
  level: Level;
  headline: string;
  reason: string;
  basis: "modeled";
  model: string;
  observationTime: string;
  forecastTime: string;
  computedAt: string;
}

/** /v1/aurora/grid. `data` is base64 of 65,160 bytes (probability 0–100),
 *  index = lon*181 + (lat+90), lon 0..359 east. Empty when the feed is down. */
export interface AuroraGridResponse extends FeedView {
  observationTime: string | null;
  forecastTime: string | null;
  lons: number;
  lats: number;
  layout: string;
  data: string;
}

export interface AuroraPointResponse extends FeedView {
  verdict: Verdict | null;
}

export interface Place {
  lat: number; // always whole degrees (DECISIONS D-006)
  lon: number;
  label: string;
}
