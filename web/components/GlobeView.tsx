"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Place } from "@/lib/types";
import { bandOf, globeProject, globeUnproject, normLon, probAt, skyAt, type Globe } from "@/lib/auroraMap";

// The aurora seen from space: orthographic globe, drag to rotate. Each pixel
// is inverse-projected to lat/lon and coloured from the exact 1° OVATION cell
// (never smoothed), our coastline mask, and the computed day/night terminator.

type Sun = { elevation: (lat: number, lon: number) => number; subsolarLon: number };

function cssColor(name: string): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return [0, 0, 0];
  c.fillStyle = "#000";
  c.fillStyle = v;
  const n = parseInt(String(c.fillStyle).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const MW = 1440; // land mask: 0.25° per pixel, equirectangular
const MH = 720;

function landMask(rings: number[][]): Uint8Array {
  const cv = document.createElement("canvas");
  cv.width = MW;
  cv.height = MH;
  const ctx = cv.getContext("2d");
  const out = new Uint8Array(MW * MH);
  if (!ctx) return out;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const x = ((ring[i] / 10 + 180) / 360) * MW;
      const y = ((90 - ring[i + 1] / 10) / 180) * MH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill("evenodd");
  const d = ctx.getImageData(0, 0, MW, MH).data;
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  return out;
}

export function GlobeView({
  cells,
  land,
  sun,
  place,
  hemi,
  size,
  theme,
  line,
  onPick,
  onHover,
}: {
  cells: Uint8Array;
  land: number[][];
  sun: Sun;
  place: Place | null;
  hemi: "north" | "south";
  size: number;
  theme: "night" | "red";
  line: { lon: number; lat: number | null }[];
  onPick: (lat: number, lon: number) => void;
  onHover: (lat: number, lon: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mask = useMemo(() => landMask(land), [land]);
  const [view, setView] = useState<{ lat0: number; lon0: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; lat0: number; lon0: number; moved: boolean } | null>(null);

  // Initial view: tilted toward the chosen hemisphere, centred on the place
  // (or on local midnight, where aurora is best).
  useEffect(() => {
    const here = place && (place.lat < 0 ? "south" : "north") === hemi;
    setView({ lat0: hemi === "north" ? 58 : -58, lon0: here ? place!.lon : normLon(sun.subsolarLon + 180) });
  }, [hemi, place, sun.subsolarLon]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv || !view || !size) return;
    const raf = requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = size * dpr;
      cv.height = size * dpr;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g: Globe = { lat0: view.lat0, lon0: view.lon0, cx: size / 2, cy: size / 2, radius: size / 2 - 14 };
      const c = {
        ocean: cssColor("--ground"),
        land: cssColor("--rule"),
        aurora: cssColor("--aurora"),
        high: cssColor("--aurora-high"),
        day: cssColor("--day-wash"),
        text: cssColor("--text"),
        focus: cssColor("--focus"),
      };
      const bandA = [0.95, 0.9, 0.62, 0.34];
      // Coarser while dragging so rotation stays smooth on phones.
      const step = dragging ? 3 : 1;
      const img = ctx.createImageData(size, size);
      const px = img.data;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const ll = globeUnproject(g, x + 0.5, y + 0.5);
          if (!ll) continue;
          const mi = Math.min(MH - 1, Math.floor(((90 - ll.lat) / 180) * MH)) * MW + Math.min(MW - 1, Math.floor(((ll.lon + 180) / 360) * MW));
          let [r, gg, b] = mask[mi] ? c.land : c.ocean;
          const band = bandOf(probAt(cells, Math.round(ll.lon), Math.round(ll.lat)));
          if (band >= 0) {
            const a = bandA[band];
            const col = band === 0 ? c.high : c.aurora;
            r = r * (1 - a) + col[0] * a;
            gg = gg * (1 - a) + col[1] * a;
            b = b * (1 - a) + col[2] * a;
          }
          const sky = skyAt(sun.elevation(ll.lat, ll.lon));
          const w = sky === "bright" ? 0.42 : sky === "twilight" ? 0.18 : 0;
          if (w) {
            r = r * (1 - w) + c.day[0] * w;
            gg = gg * (1 - w) + c.day[1] * w;
            b = b * (1 - w) + c.day[2] * w;
          }
          for (let dy = 0; dy < step && y + dy < size; dy++) {
            for (let dx = 0; dx < step && x + dx < size; dx++) {
              const i = ((y + dy) * size + (x + dx)) * 4;
              px[i] = r;
              px[i + 1] = gg;
              px[i + 2] = b;
              px[i + 3] = 255;
            }
          }
        }
      }
      ctx.clearRect(0, 0, size, size);
      // putImageData ignores the transform: draw via an offscreen canvas.
      const off = document.createElement("canvas");
      off.width = size;
      off.height = size;
      off.getContext("2d")?.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0);

      // Atmosphere rim.
      const rim = ctx.createRadialGradient(g.cx, g.cy, g.radius * 0.96, g.cx, g.cy, g.radius + 12);
      rim.addColorStop(0, "rgba(0,0,0,0)");
      rim.addColorStop(0.35, theme === "red" ? "rgba(255,60,60,0.25)" : "rgba(124,196,255,0.28)");
      rim.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rim;
      ctx.fillRect(0, 0, size, size);

      // Graticule (every 30°), broken where it goes behind the globe.
      ctx.strokeStyle = `rgba(${c.text.join(",")},0.12)`;
      ctx.lineWidth = 0.7;
      const polyline = (pts: [number, number][]) => {
        ctx.beginPath();
        let pen = false;
        for (const [lon, lat] of pts) {
          const p = globeProject(g, lon, lat);
          if (!p) {
            pen = false;
            continue;
          }
          if (pen) ctx.lineTo(p[0], p[1]);
          else ctx.moveTo(p[0], p[1]);
          pen = true;
        }
        ctx.stroke();
      };
      for (let la = -60; la <= 60; la += 30) polyline(Array.from({ length: 181 }, (_, i) => [i * 2 - 180, la] as [number, number]));
      for (let lo = -180; lo < 180; lo += 30) polyline(Array.from({ length: 91 }, (_, i) => [lo, i * 2 - 90] as [number, number]));

      // View line (dashed), same as the polar map.
      ctx.strokeStyle = `rgba(${c.text.join(",")},0.9)`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      let prev: [number, number] | null = null;
      let prevLat: number | null = null;
      for (const p of [...line, line[0]]) {
        const s = p.lat == null ? null : globeProject(g, p.lon, p.lat);
        if (!s || (prevLat != null && p.lat != null && Math.abs(p.lat - prevLat) > 2)) {
          prev = s;
          prevLat = p.lat;
          if (s) ctx.moveTo(s[0], s[1]);
          continue;
        }
        if (prev) ctx.lineTo(s[0], s[1]);
        else ctx.moveTo(s[0], s[1]);
        prev = s;
        prevLat = p.lat;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Place marker.
      if (place) {
        const p = globeProject(g, place.lon, place.lat);
        if (p) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = `rgb(${c.focus.join(",")})`;
          ctx.beginPath();
          ctx.arc(p[0], p[1], 6, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [view, size, cells, mask, sun, place, line, theme, dragging]);

  const toLL = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!view) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    return globeUnproject(
      { lat0: view.lat0, lon0: view.lon0, cx: size / 2, cy: size / 2, radius: size / 2 - 14 },
      ((e.clientX - rect.left) / rect.width) * size,
      ((e.clientY - rect.top) / rect.height) * size,
    );
  };

  return (
    <canvas
      ref={ref}
      className="map-canvas globe"
      style={{ width: size, height: size, cursor: dragging ? "grabbing" : "grab", touchAction: "none" }}
      role="img"
      aria-label="Globe view of the aurora oval; drag to rotate, tap to check a spot"
      onPointerDown={(e) => {
        if (!view) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, lat0: view.lat0, lon0: view.lon0, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) {
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) {
            d.moved = true;
            setDragging(true);
            const k = 180 / size; // a full drag across ≈ 180°
            setView({ lat0: Math.max(-89, Math.min(89, d.lat0 + dy * k)), lon0: normLon(d.lon0 - dx * k) });
          }
          return;
        }
        const ll = toLL(e);
        if (ll) onHover(Math.round(ll.lat), Math.round(ll.lon));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        setDragging(false);
        if (d && !d.moved) {
          const ll = toLL(e);
          if (ll) onPick(Math.round(ll.lat), Math.round(ll.lon));
        }
      }}
    />
  );
}
