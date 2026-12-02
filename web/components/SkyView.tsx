"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { LocalSky } from "@/lib/types";
import { azDiff, renderAurora, skyStops, visibleCurtains } from "@/lib/sky";

// A computed view of the sky toward the pole from the chosen place. Nothing
// is decorative: the sky color is the real solar elevation, the twilight glow
// sits at the Sun's real azimuth, the Moon is at its real position and phase,
// and each aurora curtain is an OVATION cell drawn at the elevation where light
// 100–250 km up would appear from here (lib/sky.ts). No model data → no aurora.

const FOV = 150; // degrees of azimuth shown
const MAX_ELEV = 50; // degrees at the top edge
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

function cssColor(name: string): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return [255, 255, 255];
  c.fillStyle = "#000";
  c.fillStyle = v;
  const n = parseInt(String(c.fillStyle).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function SkyView({
  cells,
  lat,
  lon,
  local,
  theme,
}: {
  cells: Uint8Array | null;
  lat: number;
  lon: number;
  local: LocalSky | null;
  theme: "night" | "red";
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const facing = lat < 0 ? 180 : 0;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const curtains = useMemo(() => (cells ? visibleCurtains(cells, lat, lon) : []), [cells, lat, lon]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv || !w) return;
    const raf = requestAnimationFrame(() => {
      const h = Math.round((w * 9) / 16);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = w * dpr;
      cv.height = h * dpr;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const red = theme === "red";
      const horizon = Math.round(h * 0.84);
      const xOf = (az: number) => w / 2 + (azDiff(az, facing) / (FOV / 2)) * (w / 2);
      const yOf = (el: number) => horizon - (el / MAX_ELEV) * horizon;
      const sunEl = local?.sunElevation ?? -90;

      // Sky.
      const stops = red ? ["#000000", "#050000", "#140000"] : skyStops(sunEl);
      const g = ctx.createLinearGradient(0, 0, 0, horizon);
      g.addColorStop(0, stops[0]);
      g.addColorStop(0.65, stops[1]);
      g.addColorStop(1, stops[2]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, horizon);

      // Twilight glow toward the Sun (it may be off-screen: clamp to the edge).
      if (local && sunEl > -18 && sunEl < 8 && !red) {
        const sx = Math.max(-w * 0.1, Math.min(w * 1.1, xOf(local.sunAzimuth)));
        const strength = Math.max(0, Math.min(1, (sunEl + 18) / 18));
        const rg = ctx.createRadialGradient(sx, horizon, 0, sx, horizon, w * 0.6);
        rg.addColorStop(0, `rgba(255,150,90,${0.45 * strength})`);
        rg.addColorStop(0.4, `rgba(200,110,120,${0.18 * strength})`);
        rg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, horizon);
      }

      // Elevation grid.
      ctx.strokeStyle = red ? "rgba(255,60,60,0.12)" : "rgba(160,180,210,0.10)";
      ctx.lineWidth = 1;
      ctx.font = "10px ui-monospace, Menlo, monospace";
      ctx.fillStyle = red ? "rgba(255,80,80,0.5)" : "rgba(180,195,220,0.45)";
      for (const el of [10, 20, 30, 40]) {
        const y = Math.round(yOf(el)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.fillText(`${el}°`, 6, y - 3);
      }

      // Aurora: additive light, brighter for higher probability; daylight
      // and twilight wash it out exactly as the verdict says they do.
      const visibility = sunEl >= -6 ? 0.12 : sunEl >= -12 ? 0.5 : 1;
      const [ar, ag, ab] = cssColor("--aurora");
      const [hr, hg, hb] = cssColor("--aurora-high");
      // Volumetric: every low-res pixel is a line of sight marched through
      // the 100–250 km emission layer (lib/sky.ts renderAurora), then
      // upscaled smoothly. Brightness → opacity with a soft tone curve.
      const SCALE = 4;
      const cols = Math.ceil(w / SCALE);
      const rows = Math.ceil(horizon / SCALE);
      if (cells && visibility > 0) {
        const img = renderAurora(cells, lat, lon, facing, FOV, MAX_ELEV, cols, rows);
        const off = document.createElement("canvas");
        off.width = cols;
        off.height = rows;
        const octx = off.getContext("2d");
        if (octx) {
          const id = octx.createImageData(cols, rows);
          for (let i = 0, n = cols * rows; i < n; i++) {
            // Tone curve: 10% → faint (~0.09), 30% → clear, 60%+ → vivid.
            const ga = Math.min(0.92, 1.8 * Math.pow(img[i * 2], 1.3)) * visibility;
            const ra = Math.min(0.5, 0.9 * Math.pow(img[i * 2 + 1], 1.5)) * visibility;
            const a = Math.min(1, ga + ra);
            if (a < 0.003) continue;
            id.data[i * 4] = (ar * ga + hr * ra) / a;
            id.data[i * 4 + 1] = (ag * ga + hg * ra) / a;
            id.data[i * 4 + 2] = (ab * ga + hb * ra) / a;
            id.data[i * 4 + 3] = a * 255;
          }
          octx.putImageData(id, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(off, 0, 0, w, horizon); // rows span exactly 0…MAX_ELEV
          ctx.restore();
        }
      }

      // Moon.
      if (local && local.moon.altitude > -1 && Math.abs(azDiff(local.moon.azimuth, facing)) < FOV / 2) {
        const mx = xOf(local.moon.azimuth);
        const my = yOf(Math.max(0.5, local.moon.altitude));
        const k = local.moon.illumination;
        const glow = ctx.createRadialGradient(mx, my, 0, mx, my, 90);
        glow.addColorStop(0, red ? `rgba(255,60,60,${0.25 * k})` : `rgba(220,230,255,${0.3 * k})`);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(mx - 90, my - 90, 180, 180);
        const r = 7;
        ctx.fillStyle = red ? "#3a0000" : "#2a3040";
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
        // Lit part: limb half + terminator ellipse.
        const lit = local.moon.waxing ? 1 : -1;
        const kx = 2 * k - 1;
        ctx.fillStyle = red ? "#ff5555" : "#eef2ff";
        ctx.beginPath();
        ctx.ellipse(mx, my, r, r, 0, -Math.PI / 2, Math.PI / 2, lit < 0);
        // Canvas angles grow clockwise: a gibbous terminator bulges away
        // from the lit limb, a crescent's toward it.
        ctx.ellipse(mx, my, Math.abs(kx) * r, r, 0, Math.PI / 2, -Math.PI / 2, kx > 0 !== lit > 0);
        ctx.fill();
        ctx.fillStyle = red ? "rgba(255,85,85,0.85)" : "rgba(225,231,240,0.8)";
        ctx.font = "11px ui-monospace, Menlo, monospace";
        ctx.fillText(`Moon ${Math.round(k * 100)}%`, mx + 11, my + 4);
      }

      // Ground.
      const gg = ctx.createLinearGradient(0, horizon, 0, h);
      gg.addColorStop(0, red ? "#0a0000" : "#070a12");
      gg.addColorStop(1, "#000");
      ctx.fillStyle = gg;
      ctx.fillRect(0, horizon, w, h - horizon);
      ctx.strokeStyle = red ? "rgba(255,60,60,0.35)" : "rgba(170,185,210,0.35)";
      ctx.beginPath();
      ctx.moveTo(0, horizon + 0.5);
      ctx.lineTo(w, horizon + 0.5);
      ctx.stroke();

      // Compass ticks.
      ctx.fillStyle = red ? "rgba(255,85,85,0.8)" : "rgba(200,212,232,0.75)";
      ctx.font = "10px ui-monospace, Menlo, monospace";
      ctx.textAlign = "center";
      for (let az = 0; az < 360; az += 22.5) {
        const dx = azDiff(az, facing);
        if (Math.abs(dx) > FOV / 2) continue;
        const x = xOf(az);
        ctx.fillRect(Math.round(x), horizon, 1, az % 45 === 0 ? 6 : 3);
        if (az % 45 === 0) ctx.fillText(COMPASS[Math.round(az / 22.5) % 16], x, horizon + 17);
      }
      ctx.textAlign = "start";
    });
    return () => cancelAnimationFrame(raf);
  }, [w, cells, curtains, local, facing, theme, lat, lon]);

  const brightest = curtains.reduce((m, c) => (c.prob > m ? c.prob : m), 0);
  const topEl = curtains.filter((c) => c.prob >= 10).reduce((m, c) => Math.max(m, c.high), 0);
  const label = !cells
    ? "Sky view toward the pole. The aurora model is not loaded."
    : curtains.length === 0
      ? `Sky view toward the ${facing === 0 ? "north" : "south"}: the model shows no aurora above this horizon.`
      : `Sky view toward the ${facing === 0 ? "north" : "south"}: modeled aurora up to ${brightest}% probability${
          topEl > 0 ? `, reaching about ${Math.round(topEl)}° above the horizon where it is at least 10%` : ""
        }.`;

  return (
    <div className="skyview" ref={boxRef}>
      <canvas ref={ref} role="img" aria-label={label} />
      <div className="overlay" aria-hidden="true">
        <span>
          Looking {facing === 0 ? "north" : "south"} · {FOV}° wide
        </span>
        <span>{cells ? "OVATION model · aurora 100–250 km up" : "model loading…"}</span>
      </div>
    </div>
  );
}
