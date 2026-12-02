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
  movieUrl?: string; // 48 h SDO movie
  movieTime?: string;
  movieBytes?: number;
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

export type Now = NowResponse & NowExtras;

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
  byGsm?: number | null;
  bzGsm: number | null;
  coupling?: number | null;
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
  local: LocalSky;
}

export interface Place {
  lat: number; // always whole degrees (DECISIONS D-006)
  lon: number;
  label: string;
}

// ---------- second wave (D-012…D-014) ----------

export interface SouthwardRun {
  minutes: number;
  since: string | null;
  meanBz: number;
  minBz: number;
}

export interface Drivers {
  time: string | null;
  clockAngle: number | null;
  coupling: number | null; // Newell, ×1e3 units
  pressure: number | null; // nPa
  byGsm: number | null;
  arrivalMinutes: number | null;
  arrivesAt: string | null;
  southward: SouthwardRun;
  bzMean30: number | null;
  coupling3h: { time: string; coupling: number }[] | null;
  shock: { time: string; speedBefore: number; speedAfter: number; densityRatio: number; btRatio: number; arrivesAt: string } | null;
}

export interface HemiPowerNow extends FeedView {
  north: number | null;
  south: number | null;
  forecastTime: string | null;
}

export interface DstPoint {
  time: string;
  dst: number;
}

export interface CMEImpact {
  location: string;
  arrival: string;
  glancing: boolean;
}

export interface CME {
  id: string;
  start: string;
  speed: number | null;
  halfAngle: number | null;
  latitude: number | null;
  longitude: number | null;
  type?: string;
  note: string;
  source?: string;
  link: string;
  earthArrival?: string;
  earthGlancing: boolean;
  kpRange?: number[];
  impacts: CMEImpact[];
}

export interface NowExtras {
  drivers: Drivers;
  hemiPower: HemiPowerNow;
  dst: FeedView & { latest: DstPoint | null; min24h: DstPoint | null };
  protons: FeedView & { p10: number | null; p100: number | null; sScale: number | null; time: string | null };
  f107: FeedView & { flux: number | null; time: string | null };
  cmes: FeedView & { count7d: number; earthDirected: CME[] };
}

export interface Moon {
  altitude: number;
  azimuth: number;
  illumination: number;
  waxing: boolean;
}

export interface LocalSky {
  geomagneticLat: number;
  kpNeeded: number;
  reachable: boolean;
  sunElevation: number;
  sunAzimuth: number;
  moon: Moon;
  moonPhase: string;
  nextDarkStart: string | null;
  nextDarkEnd: string | null;
  darkNow: boolean;
}

export type OutlookLevel = "good" | "possible" | "camera" | "unlikely" | "daylight";

export interface OutlookBin {
  start: string;
  end: string;
  kp: number;
  kind: KpKind;
  noaaScale?: string;
  darkMinutes: number;
  level: OutlookLevel;
  moon?: Moon;
}

export interface Night {
  date: string;
  darkStart: string | null;
  darkEnd: string | null;
  darkHours: number;
  noDarkness: boolean;
  maxKp: number;
  level: OutlookLevel;
  best: OutlookBin | null;
  moonIllumination: number;
  moonPhase: string;
  moonUpHours: number;
  kpCoveredUntil: string;
  bins: OutlookBin[];
}

export interface CloudHour {
  time: string;
  total: number;
  low: number;
  mid: number;
  high: number;
  tempC: number | null;
  feelsC: number | null;
  windKmh: number | null;
  gustKmh: number | null;
  precipProb: number | null;
  visKm: number | null;
}

export interface OutlookResponse extends FeedView {
  lat: number;
  lon: number;
  geomagneticLat: number;
  kpNeeded: number;
  reachable: boolean;
  basis: string;
  nights: Night[];
  clouds: {
    fetchedAt: string;
    model: string;
    hours: CloudHour[];
    nights: Record<string, number | null>;
    bins: Record<string, number | null>;
  } | null;
  cloudsStatus: "ok" | "unavailable";
  timezone?: string;
}

export interface PlaceResult {
  name: string;
  admin1?: string;
  country?: string;
  countryCode?: string;
  lat: number;
  lon: number;
  timezone?: string;
  population?: number;
}

export interface Region {
  number: number;
  location: string;
  latitude: number;
  longitude: number;
  area: number;
  spotClass: string;
  magClass: string;
  spots: number;
  cFlareProbability: number;
  mFlareProbability: number;
  xFlareProbability: number;
  cFlares: number;
  mFlares: number;
  xFlares: number;
}

export interface RegionsResponse extends FeedView {
  observed: string;
  items: Region[];
}

export interface FlareEvent {
  begin: string;
  peak: string;
  end?: string;
  maxClass: string;
  maxFlux: number;
}

export interface XrayPoint {
  time: string;
  flux: number;
  class: string;
}

export interface XrayResponse extends FeedView {
  hours: number;
  satellite: number;
  points: XrayPoint[];
}

export interface HemiPowerPoint {
  observation: string;
  forecast: string;
  north: number;
  south: number;
}

export interface Outlook27Response extends FeedView {
  issued: string | null;
  days: { date: string; f107: number; ap: number; maxKp: number }[];
}

export interface DiscussionResponse extends FeedView {
  issued: string | null;
  sections: { title: string; summary: string; forecast: string }[];
}

export interface EnlilResponse extends FeedView {
  frames: { time: string; url: string }[];
}

// "I see aurora" visitor reports (D-032) — unverified, never mixed into
// measured or modeled values.
export type SightingIntensity = "camera" | "faint" | "visible" | "strong";
export interface SightingCell {
  lat: number;
  lon: number;
  count: number;
  latest: string;
  strongest: SightingIntensity;
  byIntensity: Partial<Record<SightingIntensity, number>>;
}
export interface SightingsResponse {
  enabled: boolean;
  generatedAt?: string;
  hours?: number;
  total: number;
  cells: SightingCell[];
  note?: string;
}

// ---------- /v1/storm/rank (D-045): mirrors ingest/internal/api/storm.go ----------
export interface StormRankDay {
  date: string; // YYYY-MM-DD (UT)
  maxKp: number;
  ap: number | null;
  definitive: boolean;
}
export interface StormRankResponse extends FeedView {
  kp: number | null;
  kpTime: string | null;
  kpSource: string;
  from: string | null;
  to: string | null;
  before: string;
  lastReached: StormRankDay | null;
  daysReached: number;
  attribution: string;
}
