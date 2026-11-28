// The dashboard's information architecture: five categories (≤ 5 so they fit
// a phone tab bar), one shown at a time, addressed by the URL hash so Back,
// deep links and shared links work. Old single-page anchors (#s-cme …) still
// resolve, so links already shared keep landing in the right place.

export type ViewId = "tonight" | "map" | "plan" | "space" | "forecast";
export type SpaceSub = "chain" | "sun" | "cme" | "field";
export type Route = { view: ViewId; sub?: SpaceSub };

export const VIEWS: { id: ViewId; label: string; short: string; desc: string }[] = [
  { id: "tonight", label: "Tonight", short: "Tonight", desc: "Your verdict, best hour and where to look" },
  { id: "map", label: "Live map", short: "Map", desc: "Where the aurora is now, replay, what-if" },
  { id: "plan", label: "Plan", short: "Plan", desc: "Next 3 nights, 4 weeks, clearer skies" },
  { id: "space", label: "Space weather", short: "Space", desc: "Solar wind, the Sun, CMEs, instruments" },
  { id: "forecast", label: "Forecast", short: "Forecast", desc: "NOAA storm levels, odds and forecasters" },
];

export const SPACE_SUBS: { id: SpaceSub; label: string }[] = [
  { id: "chain", label: "Sun → Earth" },
  { id: "sun", label: "The Sun" },
  { id: "cme", label: "CMEs" },
  { id: "field", label: "Instruments" },
];

const LEGACY: Record<string, Route> = {
  "s-sky": { view: "tonight" },
  "s-map": { view: "map" },
  "s-nights": { view: "plan" },
  "s-chain": { view: "space", sub: "chain" },
  "s-sun": { view: "space", sub: "sun" },
  "s-cme": { view: "space", sub: "cme" },
  "s-field": { view: "space", sub: "field" },
  "s-forecast": { view: "forecast" },
};

const isView = (v: string): v is ViewId => VIEWS.some((x) => x.id === v);
const isSub = (v: string): v is SpaceSub => SPACE_SUBS.some((x) => x.id === v);

export function parseHash(hash: string): Route {
  const h = decodeURIComponent(hash.replace(/^#/, "")).trim();
  if (!h) return { view: "tonight" };
  if (LEGACY[h]) return LEGACY[h];
  const [v, s] = h.split("/");
  if (!isView(v)) return { view: "tonight" };
  if (v === "space") return { view: "space", sub: s && isSub(s) ? s : "chain" };
  return { view: v };
}

export function hashFor(r: Route): string {
  if (r.view === "space") return `#space/${r.sub ?? "chain"}`;
  return r.view === "tonight" ? "#tonight" : `#${r.view}`;
}
