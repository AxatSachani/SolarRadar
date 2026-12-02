"use client";

import { ShareSheet } from "./ShareSheet";
import { edgeFor, kpLine, reachedAt } from "@/lib/whatif";
import { CITIES } from "@/lib/cities";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AuroraGridResponse, Place, SightingCell } from "@/lib/types";
import { formatLat, formatLon, formatUTC, kpThirds, roundCoord } from "@/lib/format";
import {
  BANDS,
  CELLS,
  activityAt,
  bandOf,
  decodeGrid,
  normLon,
  peakCell,
  probAt,
  project,
  skyAt,
  sunAt,
  unproject,
  viewLine,
  type Hemisphere,
  type Projection,
} from "@/lib/auroraMap";
import { AsOf } from "./AsOf";
import dynamic from "next/dynamic";
import { Icon } from "./Icon";
// The globe is opt-in: its code loads only when someone switches to it.
const GlobeView = dynamic(() => import("./GlobeView").then((m) => m.GlobeView), { ssr: false });

// Live OVATION aurora map (slice 7). Polar view, one 1° model cell per block —
// never smoothed or interpolated (§2.1). Land outlines are Natural Earth
// (public domain), vendored and served from our origin; the browser never
// talks to NOAA (§2.2). Loaded only when scrolled near, to spare 3G users.

const LAND_URL = "/geo/land-110m.v1.json";
const EDGE_LAT = 30; // disc edge: wide enough for the oval in a G5 storm
const MAX_SIZE = 640;

type Grid = { resp: AuroraGridResponse; cells: Uint8Array | null };

function shortLabel(place: Place) {
  if ((place as { via?: string }).via === "location" || /^your location/i.test(place.label)) return "You";
  if (place.label.startsWith("map point")) return `${formatLat(place.lat)} ${formatLon(place.lon)}`;
  return place.label.split(",")[0];
}

// Theme tokens as RGB. The canvas normalizes any CSS color (#f55, #000,
// rgb(), names) to #rrggbb for us; browsers DO shorten hex in computed styles.
let normalizer: CanvasRenderingContext2D | null = null;
function cssColor(name: string): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  normalizer ??= document.createElement("canvas").getContext("2d");
  if (!normalizer) return [0, 0, 0];
  normalizer.fillStyle = "#000";
  normalizer.fillStyle = v; // invalid values are ignored, leaving black
  const n = parseInt(String(normalizer.fillStyle).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgba = ([r, g, b]: [number, number, number], a = 1) => `rgba(${r},${g},${b},${a})`;

export function AuroraMap({
  place,
  onPick,
  theme,
  now,
  gridResp,
  gridError,
  kpNow = null,
  sightings = null,
  power = null,
  aside,
}: {
  place: Place | null;
  onPick: (p: Place) => void;
  theme: "night" | "red";
  now: Date | null;
  gridResp: AuroraGridResponse | null; // shared with the sky view (one download)
  gridError: boolean;
  /** NOAA's current Kp estimate, shown next to the what-if slider. */
  kpNow?: number | null;
  /** Visitor reports, last 3 h — unverified (D-032). */
  sightings?: SightingCell[] | null;
  /** NOAA hemispheric auroral power now, GW (Map view summary tiles). */
  power?: { north: number | null; south: number | null; time: string | null } | null;
  /** Extra content for the side column (the Map view puts the live places list here). */
  aside?: React.ReactNode;
}) {
  const [showReports, setShowReports] = useState(true);
  const sectionRef = useRef<HTMLElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [land, setLand] = useState<number[][] | null>(null);
  const [size, setSize] = useState(0);
  const [hemi, setHemi] = useState<Hemisphere>("north");
  const [mode, setMode] = useState<"polar" | "globe">("polar");
  const [hover, setHover] = useState<string | null>(null);
  // "What if Kp were …?" (lib/whatif): null = off.
  const [whatIf, setWhatIf] = useState<number | null>(null);
  const [sweeping, setSweeping] = useState(false);

  // Follow the chosen place's hemisphere.
  useEffect(() => {
    if (place) setHemi(place.lat < 0 ? "south" : "north");
  }, [place]);

  // Lazy: start loading only when the section approaches the viewport.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true), {
      rootMargin: "300px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    fetch(LAND_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { rings: number[][] }) => live && setLand(j.rings))
      .catch(() => live && setLand([])); // map still works without outlines
    return () => {
      live = false;
    };
  }, [visible]);

  const grid: Grid | null = useMemo(() => {
    if (!gridResp) return null;
    try {
      return { resp: gridResp, cells: gridResp.data ? decodeGrid(gridResp.data) : null };
    } catch {
      return { resp: { ...gridResp, status: "down" }, cells: null }; // malformed grid: show nothing
    }
  }, [gridResp]);
  const error = gridError ? "Couldn't reach the data service to refresh the map." : null;

  // Square canvas that tracks its container width.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(Math.min(MAX_SIZE, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- replay: OVATION runs our server recorded (/v1/aurora/history) ----
  type RFrame = { forecast: string; observation: string; cells: Uint8Array };
  const [replay, setReplay] = useState<{ frames: RFrame[]; i: number; playing: boolean } | null>(null);
  const [replayMsg, setReplayMsg] = useState<string | null>(null);
  const startReplay = async () => {
    setReplayMsg("Loading recorded model runs…");
    try {
      const r = await fetch("/api/v1/aurora/history?hours=6&step=10", { cache: "no-store" });
      const j = (await r.json()) as { frames: { forecastTime: string; observationTime: string; cells: string }[] };
      const frames = j.frames.map((f) => {
        const g = new Uint8Array(CELLS);
        const bin = atob(f.cells);
        for (let k = 0; k + 2 < bin.length; k += 3) {
          const idx = bin.charCodeAt(k) | (bin.charCodeAt(k + 1) << 8);
          if (idx < CELLS) g[idx] = bin.charCodeAt(k + 2);
        }
        return { forecast: f.forecastTime, observation: f.observationTime, cells: g };
      });
      if (frames.length < 2) {
        setReplayMsg("Not enough history yet: our server records each model run as it arrives. Check back in an hour.");
        return;
      }
      setReplayMsg(null);
      setReplay({ frames, i: 0, playing: true });
    } catch {
      setReplayMsg("Replay is unavailable right now.");
    }
  };
  useEffect(() => {
    if (!replay?.playing) return;
    const id = setInterval(
      () => setReplay((r) => (r ? { ...r, i: r.i + 1 >= r.frames.length ? r.frames.length - 1 : r.i + 1, playing: r.i + 1 < r.frames.length - 1 } : r)),
      500,
    );
    return () => clearInterval(id);
  }, [replay?.playing]);
  const frame = replay ? replay.frames[replay.i] : null;

  const cells = frame?.cells ?? grid?.cells ?? null;
  const forecastTime = frame ? new Date(frame.forecast) : grid?.resp.forecastTime ? new Date(grid.resp.forecastTime) : null;
  const sun = useMemo(() => (forecastTime ? sunAt(forecastTime) : null), [forecastTime?.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const line = useMemo(() => (cells ? viewLine(cells, hemi) : null), [cells, hemi]);
  const wiLine = useMemo(() => (whatIf != null ? kpLine(whatIf, hemi) : null), [whatIf, hemi]);
  const wiReach = useMemo(
    () =>
      whatIf != null
        ? reachedAt(
            whatIf,
            CITIES.filter((x) => (x.lat < 0 ? "south" : "north") === hemi),
          )
        : null,
    [whatIf, hemi],
  );
  // Sweep Kp 0 → 9 over ~6 s (user-started; stops on any slider input).
  useEffect(() => {
    if (!sweeping) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(9, ((t - t0) / 6000) * 9);
      setWhatIf(Math.round(k * 3) / 3);
      if (k < 9) raf = requestAnimationFrame(step);
      else setSweeping(false);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [sweeping]);

  const proj: Projection | null = useMemo(() => {
    if (!size || !sun) return null;
    // Rotate so the chosen place sits at the bottom (face the pole = face the
    // real horizon). Otherwise put local midnight there: where aurora is best.
    const placeHere = place && (place.lat < 0 ? "south" : "north") === hemi;
    const rotation = placeHere ? place!.lon : normLon(sun.subsolarLon + 180);
    return { hemisphere: hemi, rotation, edgeLat: EDGE_LAT, cx: size / 2, cy: size / 2, radius: size / 2 - 22 };
  }, [size, sun, place, hemi]);

  // ---- draw ----
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !proj || !cells || !sun || !land || !line) return;
    // rAF: runs after the parent has applied the theme attribute, so CSS
    // variables read below are the current theme's.
    const raf = requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const c = {
        ocean: cssColor("--ground"),
        land: cssColor("--rule"),
        coast: cssColor("--muted"),
        text: cssColor("--text"),
        aurora: cssColor("--aurora"),
        high: cssColor("--aurora-high"),
        day: cssColor("--day-wash"),
        focus: cssColor("--focus"),
      };
      const { cx, cy, radius } = proj;
      const north = hemi === "north";

      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = rgba(c.ocean);
      ctx.fillRect(0, 0, size, size);

      // Land. Skip rings wholly in the other hemisphere: Antarctica would
      // otherwise wrap around the far pole and flood the northern disc.
      const landPath = new Path2D();
      for (const ring of land) {
        let any = false;
        for (let i = 1; i < ring.length; i += 2) if (north ? ring[i] > 0 : ring[i] < 0) any = true;
        if (!any) continue;
        for (let i = 0; i < ring.length; i += 2) {
          const [x, y] = project(proj, ring[i] / 10, ring[i + 1] / 10);
          if (i === 0) landPath.moveTo(x, y);
          else landPath.lineTo(x, y);
        }
        landPath.closePath();
      }
      ctx.fillStyle = rgba(c.land);
      ctx.fill(landPath);

      // Aurora cells + daylight wash, per CSS pixel.
      const bandRGBA: [number, number, number, number][] = [
        [...c.high, 0.95],
        [...c.aurora, 0.9],
        [...c.aurora, 0.62],
        [...c.aurora, 0.34],
      ];
      const img = new ImageData(size, size);
      const px = img.data;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const ll = unproject(proj, x + 0.5, y + 0.5);
          if (!ll) continue;
          let r = 0,
            g = 0,
            b = 0,
            a = 0;
          const band = bandOf(probAt(cells, Math.round(ll.lon), Math.round(ll.lat)));
          if (band >= 0) [r, g, b, a] = bandRGBA[band];
          const sky = skyAt(sun.elevation(ll.lat, ll.lon));
          const wa = sky === "bright" ? 0.42 : sky === "twilight" ? 0.18 : 0;
          if (wa > 0) {
            const oa = wa + a * (1 - wa);
            r = (c.day[0] * wa + r * a * (1 - wa)) / oa;
            g = (c.day[1] * wa + g * a * (1 - wa)) / oa;
            b = (c.day[2] * wa + b * a * (1 - wa)) / oa;
            a = oa;
          }
          if (a === 0) continue;
          const i = (y * size + x) * 4;
          px[i] = r;
          px[i + 1] = g;
          px[i + 2] = b;
          px[i + 3] = a * 255;
        }
      }
      const off = document.createElement("canvas");
      off.width = size;
      off.height = size;
      off.getContext("2d")?.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0, size, size);

      // Coastlines on top so geography stays readable under the oval.
      ctx.strokeStyle = rgba(c.coast, 0.75);
      ctx.lineWidth = 0.8;
      ctx.stroke(landPath);

      // Graticule.
      ctx.strokeStyle = rgba(c.coast, 0.28);
      ctx.lineWidth = 0.6;
      for (let a = 40; a <= 80; a += 10) {
        ctx.beginPath();
        ctx.arc(cx, cy, ((90 - a) / (90 - EDGE_LAT)) * radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let lon = -180; lon < 180; lon += 30) {
        const [x0, y0] = project(proj, lon, north ? 80 : -80);
        const [x1, y1] = project(proj, lon, north ? EDGE_LAT : -EDGE_LAT);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }

      // View line: dashed, so it reads without color.
      ctx.strokeStyle = rgba(c.text, 0.95);
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      // Lift the pen at gaps and at jumps > 2° between neighbouring longitudes:
      // a patchy oval is drawn as patches, not joined by invented chords.
      let prev: number | null = null;
      for (const p of [...line, line[0]]) {
        if (p.lat == null) {
          prev = null;
          continue;
        }
        const [x, y] = project(proj, p.lon, p.lat);
        if (prev != null && Math.abs(p.lat - prev) <= 2) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        prev = p.lat;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // What-if line (hypothetical): solid, focus colour, labelled.
      if (wiLine && wiLine.length && whatIf != null) {
        ctx.strokeStyle = rgba(c.focus, 0.95);
        ctx.lineWidth = 3;
        ctx.shadowColor = rgba(c.focus, 0.6);
        ctx.shadowBlur = 8;
        ctx.beginPath();
        // Join neighbouring longitudes; lift the pen at gaps; close across
        // the ±180° seam only when the line actually wraps around.
        wiLine.forEach((p, i) => {
          const [x, y] = project(proj, p.lon, p.lat);
          if (i > 0 && p.lon - wiLine[i - 1].lon <= 4) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        const first = wiLine[0];
        const lastP = wiLine[wiLine.length - 1];
        if (first.lon + 360 - lastP.lon <= 4) {
          const [x, y] = project(proj, first.lon, first.lat);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      ctx.restore();

      // Disc edge + latitude labels along the bottom spoke (outside the clip).
      ctx.strokeStyle = rgba(c.coast, 0.6);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = "11px 'Atkinson Hyperlegible', system-ui, sans-serif";
      ctx.fillStyle = rgba(c.text, 0.8);
      ctx.textAlign = "left";
      for (const a of [40, 50, 60, 70]) {
        const r = ((90 - a) / (90 - EDGE_LAT)) * radius;
        ctx.fillText(`${a}°`, cx + r * Math.SQRT1_2 + 3, cy - r * Math.SQRT1_2 - 3);
      }
      ctx.textAlign = "center";
      ctx.fillText(north ? "North Pole" : "South Pole", cx, cy - 6);
      ctx.fillText(`${formatLon(Math.round(proj.rotation))} ↓`, cx, size - 6);

      // Visitor reports (unverified): diamonds — a different shape from the
      // place marker — sized by count, coloured by the strongest intensity.
      if (showReports && sightings && !replay) {
        const col: Record<string, string> = { camera: rgba(c.focus), faint: rgba(c.aurora, 0.75), visible: rgba(c.aurora), strong: rgba(c.high) };
        for (const sc of sightings) {
          if ((sc.lat < 0 ? "south" : "north") !== hemi || Math.abs(sc.lat) < EDGE_LAT) continue;
          const [x, y] = project(proj, sc.lon, sc.lat);
          const r = Math.min(10, 5 + Math.log2(sc.count) * 1.6);
          ctx.beginPath();
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
          ctx.fillStyle = col[sc.strongest] ?? rgba(c.aurora);
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = rgba(c.ocean, 0.95);
          ctx.stroke();
          if (sc.count > 1) {
            ctx.font = "bold 10px 'Atkinson Hyperlegible', system-ui, sans-serif";
            ctx.textAlign = "left";
            ctx.lineWidth = 3;
            ctx.strokeText(String(sc.count), x + r + 2, y + 4);
            ctx.fillStyle = rgba(c.text);
            ctx.fillText(String(sc.count), x + r + 2, y + 4);
            ctx.textAlign = "center";
          }
        }
      }

      // Chosen place.
      if (place && (place.lat < 0 ? "south" : "north") === hemi) {
        const [x, y] = project(proj, place.lon, place.lat);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = rgba(c.ocean);
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = rgba(c.focus);
        ctx.stroke();
        ctx.fillStyle = rgba(c.focus);
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "bold 13px 'Atkinson Hyperlegible', system-ui, sans-serif";
        ctx.lineWidth = 3;
        ctx.strokeStyle = rgba(c.ocean, 0.9);
        ctx.strokeText(shortLabel(place), x, y + 22);
        ctx.fillStyle = rgba(c.text);
        ctx.fillText(shortLabel(place), x, y + 22);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [proj, cells, sun, land, line, place, hemi, size, theme, wiLine, whatIf, sightings, showReports, replay]);

  // ---- words: the map's text alternative and caption (§2.7) ----
  const stats = useMemo(() => {
    if (!cells || !line || !sun) return null;
    const pk = peakCell(cells, hemi);
    // Most equatorward reach of the view line where the sky is dark.
    let reach: { lat: number; lon: number } | null = null;
    for (const p of line) {
      if (p.lat == null || skyAt(sun.elevation(p.lat, p.lon)) !== "dark") continue;
      if (!reach || Math.abs(p.lat) < Math.abs(reach.lat)) reach = { lat: p.lat, lon: p.lon };
    }
    return { pk, reach };
  }, [cells, line, sun, hemi]);
  const where = hemi === "north" ? "northern" : "southern";
  const summary = stats
    ? `${stats.pk.prob > 0 ? `Highest modeled chance in the ${where} hemisphere: ${stats.pk.prob}% near ${formatLat(stats.pk.lat)} ${formatLon(stats.pk.lon)}.` : `The model shows no aurora in the ${where} hemisphere right now.`} ${
        stats.reach
          ? `Where it's dark, the view line reaches as far as ${formatLat(stats.reach.lat)} (near ${formatLon(stats.reach.lon)}).`
          : "Nowhere that is dark right now reaches even a low chance."
      }`
    : null;
  const reportCount = (sightings ?? []).filter((x) => (x.lat < 0 ? "south" : "north") === hemi).reduce((a, x) => a + x.count, 0);
  const hemiPower = power ? (hemi === "north" ? power.north : power.south) : null;

  const cellAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!proj) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const ll = unproject(proj, ((e.clientX - rect.left) / rect.width) * size, ((e.clientY - rect.top) / rect.height) * size);
    if (!ll) return null;
    return { lat: roundCoord(ll.lat), lon: roundCoord(normLon(ll.lon)) };
  };

  const describeCell = (lat: number, lon: number) => {
    if (!cells || !sun) return null;
    const a = activityAt(cells, lat, lon);
    const sky = skyAt(sun.elevation(lat, lon));
    const skyWord = sky === "dark" ? "dark sky" : sky === "twilight" ? "twilight" : "daylight";
    return `${formatLat(lat)} ${formatLon(lon)}: ${a.overhead}% overhead, up to ${a.horizon}% on the poleward horizon, ${skyWord}. Tap to check this spot.`;
  };

  const resp = grid?.resp;
  const down = resp && (resp.status === "down" || !cells);

  return (
    <section className="map-section grid" aria-label="Live aurora map" ref={sectionRef}>
      <div className="panel">
        <div className="panel-head map-tools">
          <div className="tool-group" role="group" aria-label="View">
            <div className="seg" role="group" aria-label="Hemisphere">
              {(["north", "south"] as const).map((h) => (
                <button key={h} type="button" aria-pressed={hemi === h} onClick={() => setHemi(h)}>
                  {h === "north" ? "Northern lights" : "Southern lights"}
                </button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Projection">
              <button type="button" aria-pressed={mode === "polar"} onClick={() => setMode("polar")}>
                Map
              </button>
              <button type="button" aria-pressed={mode === "globe"} onClick={() => setMode("globe")}>
                Globe
              </button>
            </div>
          </div>
          <div className="tool-group" role="group" aria-label="Tools">
            {replay ? (
              <button className="button" type="button" onClick={() => setReplay(null)}>
                <Icon name="live" size={12} /> Back to live
              </button>
            ) : (
              <button className="button" type="button" onClick={startReplay} disabled={!grid?.cells}>
                <Icon name="replay" /> Replay last 6 h
              </button>
            )}
            {mode === "polar" && (
              <button
                className="button"
                type="button"
                aria-pressed={whatIf != null}
                onClick={() => (whatIf == null ? setWhatIf(Math.max(5, Math.round((kpNow ?? 5) * 3) / 3)) : (setWhatIf(null), setSweeping(false)))}
              >
                {whatIf == null ? (
                  "What if Kp were…"
                ) : (
                  <>
                    <Icon name="x" /> What-if
                  </>
                )}
              </button>
            )}
            <ShareSheet
              kind="now"
              path="/now"
              name="aurora-map"
              text="Where the aurora is right now, from NOAA's live model:"
              defaultFormat="square"
              label="Share map"
            />
          </div>
        </div>
        {whatIf != null && mode === "polar" && (
          <div className="whatif" role="group" aria-label="What if Kp were higher">
            <div className="whatif-row">
              <label htmlFor="whatif-kp" className="whatif-kp">
                Kp <strong>{kpThirds(whatIf)}</strong>
              </label>
              <input
                id="whatif-kp"
                type="range"
                min={0}
                max={9}
                step={1 / 3}
                value={whatIf}
                onChange={(e) => {
                  setSweeping(false);
                  setWhatIf(Number(e.target.value));
                }}
                aria-valuetext={`Kp ${kpThirds(whatIf)}`}
              />
              <button className="button ghost" type="button" onClick={() => setSweeping(true)} disabled={sweeping}>
                <Icon name="play" size={12} /> Sweep 0–9
              </button>
            </div>
            <p className="small" aria-live="polite">
              <strong>Hypothetical.</strong> At Kp {kpThirds(whatIf)} the rule of thumb puts aurora in view down to about {edgeFor(whatIf).toFixed(1)}° magnetic
              latitude (solid line).{" "}
              {wiReach && wiReach.length > 0
                ? `${wiReach.length} of our ${hemi === "north" ? "northern" : "southern"} places would be in range — furthest from the pole: ${wiReach
                    .slice(0, 5)
                    .map((x) => x.name)
                    .join(", ")}.`
                : "None of our places would be in range."}
            </p>
            <p className="small faint">
              NOAA&apos;s Kp now: {kpNow != null ? kpThirds(kpNow) : "unavailable"}. Not a forecast — the dashed line is the live model. The rule stops at Kp 9;
              the most extreme storms have been seen further from the pole.
            </p>
          </div>
        )}
        {replay && frame && (
          <div className="player" style={{ marginTop: 0, marginBottom: 8 }}>
            <button
              className="button"
              type="button"
              aria-pressed={replay.playing}
              onClick={() => setReplay((r) => r && { ...r, playing: !r.playing, i: !r.playing && r.i >= r.frames.length - 1 ? 0 : r.i })}
            >
              <Icon name={replay.playing ? "pause" : "play"} size={14} />
            </button>
            <input
              type="range"
              min={0}
              max={replay.frames.length - 1}
              value={replay.i}
              aria-label="Model run"
              onChange={(e) => setReplay((r) => r && { ...r, i: Number(e.target.value), playing: false })}
            />
            <span className="mono small" style={{ whiteSpace: "nowrap" }}>
              {formatUTC(frame.forecast, now ?? undefined)}
            </span>
          </div>
        )}
        {replayMsg && (
          <p className="small muted" role="status">
            {replayMsg}
          </p>
        )}
        {(replay || mode === "globe") && (
          <span className="small faint">
            {replay
              ? `Replay: NOAA OVATION run ${replay.i + 1} of ${replay.frames.length}, recorded by SolarRadar (every 10 min, gaps = missed runs)`
              : "Drag to rotate · tap to check a spot"}
          </span>
        )}

        <div className="map-wrap" ref={wrapRef}>
          {down ? (
            <p className="unavailable" role="alert">
              The aurora model is unavailable right now. We don&apos;t draw a map without real model data; this retries every 5 minutes.
            </p>
          ) : !cells || !land ? (
            <p className="lede" aria-busy="true">
              {error ?? "Loading the aurora model…"}
            </p>
          ) : null}
          <canvas
            ref={canvasRef}
            className="map-canvas"
            style={{ width: size, height: size, display: cells && land && !down && mode === "polar" ? "block" : "none" }}
            role="img"
            aria-label={summary ? `Aurora map. ${summary}` : "Aurora map"}
            onPointerMove={(e) => {
              const c = cellAt(e);
              setHover(c ? describeCell(c.lat, c.lon) : null);
            }}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => {
              const c = cellAt(e);
              if (c) onPick({ lat: c.lat, lon: c.lon, label: `map point near ${formatLat(c.lat)} ${formatLon(c.lon)}` });
            }}
          />
          {mode === "globe" && cells && land && sun && line && !down && size > 0 && (
            <GlobeView
              cells={cells}
              land={land}
              sun={sun}
              place={place}
              hemi={hemi}
              size={size}
              theme={theme}
              line={line}
              onPick={(lat, lon) => onPick({ lat, lon, label: `map point near ${formatLat(lat)} ${formatLon(lon)}` })}
              onHover={(lat, lon) => setHover(describeCell(lat, lon))}
            />
          )}
        </div>

        {/* Hover readout; on touch screens (no hover) the slot holds the hint. */}
        <p className={`map-readout${hover ? "" : " hint"}`} aria-hidden="true" style={{ display: cells && !down && mode === "polar" ? undefined : "none" }}>
          {hover ?? "Tap anywhere on the map to check that spot"}
        </p>
      </div>
      {cells && !down && (
        <div className="map-side">
          <div className="panel">
            {stats && (
              <div className="map-stats" aria-label={summary ?? undefined}>
                <div className="ms">
                  <span className="ms-l">Strongest now</span>
                  <strong>{stats.pk.prob > 0 ? `${stats.pk.prob}%` : "none"}</strong>
                  <span className="ms-s">
                    {stats.pk.prob > 0 ? `near ${formatLat(stats.pk.lat)} ${formatLon(stats.pk.lon)}` : `no aurora in the ${where} model`}
                  </span>
                </div>
                <div className="ms">
                  <span className="ms-l">View line reaches</span>
                  <strong>{stats.reach ? formatLat(stats.reach.lat) : "—"}</strong>
                  <span className="ms-s">{stats.reach ? `where dark, near ${formatLon(stats.reach.lon)}` : "nowhere dark reaches a low chance"}</span>
                </div>
                <div className="ms">
                  <span className="ms-l">Aurora power</span>
                  <strong>{hemiPower != null ? `${Math.round(hemiPower)} GW` : "—"}</strong>
                  <span className="ms-s">
                    {hemiPower == null
                      ? "unavailable"
                      : hemiPower >= 100
                        ? "storm-level oval"
                        : hemiPower >= 50
                          ? "active oval"
                          : hemiPower >= 20
                            ? "moderate"
                            : "quiet"}{" "}
                    · {hemi}
                  </span>
                </div>
                <div className="ms">
                  <span className="ms-l">Visitor reports</span>
                  <strong>{reportCount}</strong>
                  <span className="ms-s">last 3 h · unverified</span>
                </div>
              </div>
            )}

            <div className="scale" aria-label="Colour key">
              <div className="scale-bar" aria-hidden="true">
                {[...BANDS].reverse().map((b) => (
                  <span key={b.label} className={`band-${BANDS.indexOf(b)}`} />
                ))}
              </div>
              <div className="scale-labels">
                {[...BANDS].reverse().map((b) => (
                  <span key={b.label}>
                    <b>{b.label}</b>{" "}
                    {b.meaning
                      .replace("visible low on the horizon from ~550 km away", "low on the horizon")
                      .replace("faint; cameras may catch it", "faint · camera")}
                  </span>
                ))}
              </div>
              <ul className="keys">
                <li>
                  <span className="swatch line" aria-hidden="true" /> view line (edge of a low chance, if dark)
                </li>
                <li>
                  <span className="swatch day" aria-hidden="true" /> daylight / twilight
                </li>
                <li>
                  <span className="swatch report" aria-hidden="true" /> visitor reports{" "}
                  <button type="button" className="linkish" aria-pressed={showReports} onClick={() => setShowReports(!showReports)}>
                    {showReports ? "hide" : "show"}
                  </button>
                </li>
              </ul>
            </div>

            <p className="provenance">
              NOAA OVATION Prime
              {frame
                ? ` for ${formatUTC(frame.forecast, now ?? undefined)} (replay)`
                : resp?.forecastTime && ` for ${formatUTC(resp.forecastTime, now ?? undefined)}`}
              {resp?.observationTime && `, from solar wind measured ${formatUTC(resp.observationTime, now ?? undefined)}`}. A forecast, not a guarantee.{" "}
              <AsOf time={resp?.dataTime} status={resp?.status ?? "down"} now={now} prefix="model run" />
              {error && (
                <span className="asof stale">
                  {" "}
                  <Icon name="warn" size={12} /> {error} Showing the last map we received.
                </span>
              )}{" "}
              Coastlines: Natural Earth.
            </p>
          </div>
          {aside}
        </div>
      )}
    </section>
  );
}
