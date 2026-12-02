"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { auroraStrength } from "@/lib/backdrop";

// The live console display behind the dashboard: wireframe line art, one
// scene per category, so a newcomer reads the whole chain at a glance —
// Sun → solar wind → Earth's auroral oval → curtains over your horizon.
// Every moving quantity is a real, timestamped measurement:
//   aurora strands / oval  ← NOAA hemispheric auroral power (GW)
//   solar-wind particles   ← measured wind speed (km/s) and density (p/cm³)
// A missing feed means that element is not drawn and the caption says so
// (§2.1). Decorative otherwise: aria-hidden, pausable (WCAG 2.2.2), a still
// frame under prefers-reduced-motion, off in red night-vision mode.

export type Scene = "sky" | "earth" | "sun";
export type BackdropLive = {
  power: number | null; // GW, the viewer's hemisphere
  powerTime: string | null;
  hemi: "N" | "S";
  speed: number | null;
  density: number | null;
  windTime: string | null;
};

const SCALE = 0.75; // line art needs more resolution than a soft painting
const FRAME_MS = 1000 / 30;
const FADE_MS = 800;
const MOTION_KEY = "sr.motion";
const CY = "0,229,255";
const GR = "57,255,136";
const AM = "255,176,0";
const RD = "255,61,110";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Star = { x: number; y: number; a: number; tw: number; ph: number };
type Particle = { th: number; d: number; v: number };

export function Backdrop({ scene, live, disabled }: { scene: Scene; live: BackdropLive; disabled?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef(live);
  const sceneRef = useRef(scene);
  const redrawRef = useRef<() => void>(() => {});
  const [paused, setPaused] = useState(false);
  // The caption steps aside while the page scrolls, so it never sits on top
  // of what you're reading; it returns once scrolling stops (D-050).
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = () => {
      setScrolling(true);
      clearTimeout(t);
      t = setTimeout(() => setScrolling(false), 1200);
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => {
      window.removeEventListener("scroll", on);
      clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    try {
      if (localStorage.getItem(MOTION_KEY) === "off") setPaused(true);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.dataset.motion = paused ? "off" : "on";
    try {
      localStorage.setItem(MOTION_KEY, paused ? "off" : "on");
    } catch {}
  }, [paused]);

  useEffect(() => {
    liveRef.current = live;
    redrawRef.current();
  }, [live]);

  useEffect(() => {
    sceneRef.current = scene;
    redrawRef.current();
  }, [scene]);

  useEffect(() => {
    if (disabled) return;
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let H = 0;
    let stars: Star[] = [];
    let ridge: number[] = [];
    let parts: Particle[] = [];
    let raf = 0;
    let last = 0;
    let t = 20;
    let from: Scene = sceneRef.current;
    let to: Scene = sceneRef.current;
    let fadeAt = -FADE_MS;
    let clock = 0;

    const resize = () => {
      W = Math.max(2, Math.ceil(innerWidth * SCALE));
      H = Math.max(2, Math.ceil(innerHeight * SCALE));
      cv.width = W;
      cv.height = H;
      const r = rng(7);
      const n = Math.min(220, Math.round((W * H) / 2600));
      stars = Array.from({ length: n }, () => ({ x: r() * W, y: r() * H * 0.8, a: 0.25 + r() * 0.5, tw: 0.5 + r() * 2, ph: r() * 6.3 }));
      const q = rng(3);
      const k = [q() * 6, q() * 6, q() * 6];
      ridge = Array.from({ length: Math.ceil(W / 6) + 2 }, (_, i) => {
        const u = (i * 6) / W;
        return H * (0.84 - 0.07 * (0.5 * Math.sin(u * 5.1 + k[0]) + 0.3 * Math.sin(u * 13.7 + k[1]) + 0.2 * Math.sin(u * 31 + k[2])));
      });
      parts = [];
    };

    const strength = () => auroraStrength(liveRef.current.power);
    const line = (rgb: string, a: number, w = 1) => {
      ctx.strokeStyle = `rgba(${rgb},${a})`;
      ctx.lineWidth = w;
    };

    function drawStars() {
      for (const s of stars) {
        ctx!.fillStyle = `rgba(200,240,255,${s.a * (0.6 + 0.4 * Math.sin(t * s.tw + s.ph))})`;
        ctx!.fillRect(s.x, s.y, 1, 1);
      }
    }

    // Horizon scope: perspective floor grid, wireframe ridge, aurora strands.
    function sky(a: number) {
      const I = strength();
      const hy = H * 0.86;
      ctx!.globalAlpha = a;
      // floor grid converging on the horizon
      line(CY, 0.14);
      ctx!.beginPath();
      for (let i = -12; i <= 12; i++) {
        ctx!.moveTo(W / 2 + i * W * 0.02, hy);
        ctx!.lineTo(W / 2 + i * W * 0.16, H);
      }
      const drift = (t * 0.08) % 1;
      for (let j = 0; j < 8; j++) {
        const f = (j + drift) / 8;
        const y = hy + (H - hy) * f * f;
        ctx!.moveTo(0, y);
        ctx!.lineTo(W, y);
      }
      ctx!.stroke();
      // horizon + azimuth ticks
      line(CY, 0.35);
      ctx!.beginPath();
      ctx!.moveTo(0, hy);
      ctx!.lineTo(W, hy);
      for (let x = 0; x <= W; x += W / 32) {
        ctx!.moveTo(x, hy);
        ctx!.lineTo(x, hy - (Math.round(x / (W / 32)) % 4 === 0 ? 8 : 4));
      }
      ctx!.stroke();
      // aurora strands from the measured power
      if (I > 0) {
        const hc = H * (0.14 + 0.42 * I);
        const redA = Math.max(0, (I - 0.45) / 0.55);
        const sp = 0.5 + 0.9 * I;
        ctx!.globalCompositeOperation = "lighter";
        for (let c = 0; c < 2; c++) {
          const by = H * (0.62 + c * 0.08);
          for (let x = 0; x < W; x += 3) {
            const u = x / W;
            const y0 = by + H * 0.05 * Math.sin(u * 4.2 + t * 0.11 * sp + c * 1.7) + H * 0.02 * Math.sin(u * 11 - t * 0.23 * sp + c);
            const fold = 0.5 + 0.5 * Math.sin(u * 9 + t * 0.3 * sp + c * 2.3);
            const b = (0.2 + 0.8 * fold * fold * fold) * (0.8 + 0.2 * Math.sin(x * 0.7 + t * 6));
            const h = hc * (0.5 + 0.5 * (0.5 + 0.5 * Math.sin(u * 7 - t * 0.17 * sp + c)));
            const g = ctx!.createLinearGradient(0, y0, 0, y0 - h);
            g.addColorStop(0, `rgba(${GR},${(0.25 + 0.4 * I) * b})`);
            g.addColorStop(0.7, `rgba(${GR},${0.08 * b})`);
            g.addColorStop(1, `rgba(${redA > 0 ? RD : GR},${redA * 0.35 * b})`);
            ctx!.strokeStyle = g;
            ctx!.lineWidth = 1;
            ctx!.beginPath();
            ctx!.moveTo(x + 0.5, y0);
            ctx!.lineTo(x + 0.5, y0 - h);
            ctx!.stroke();
          }
        }
        ctx!.globalCompositeOperation = "source-over";
      }
      // wireframe ridge (drawn over the aurora's foot)
      ctx!.fillStyle = "rgba(1,3,6,0.9)";
      ctx!.beginPath();
      ctx!.moveTo(0, hy);
      ridge.forEach((y, i) => ctx!.lineTo(i * 6, Math.min(y, hy)));
      ctx!.lineTo(W, hy);
      ctx!.closePath();
      ctx!.fill();
      line(CY, 0.45);
      ctx!.beginPath();
      ridge.forEach((y, i) => (i ? ctx!.lineTo(i * 6, Math.min(y, hy)) : ctx!.moveTo(0, Math.min(y, hy))));
      ctx!.stroke();
    }

    // Wireframe globe, slowly turning, with the auroral oval at ~67° latitude.
    function earth(a: number) {
      const I = strength();
      // parked at the right edge so the pole and oval sit in the margin
      const R = Math.min(H * 0.42, W * 0.3);
      const cx = W - Math.max(R * 0.15, W * 0.03);
      const cy = H * 0.68;
      const tilt = (35 * Math.PI) / 180;
      const rot = t * 0.04;
      const south = liveRef.current.hemi === "S";
      const P = (lat: number, lon: number) => {
        const la = ((south ? -lat : lat) * Math.PI) / 180;
        const lo = (lon * Math.PI) / 180 - rot;
        const sgn = south ? -1 : 1;
        const z = Math.sin(tilt) * Math.sin(la) * sgn + Math.cos(tilt) * Math.cos(la) * Math.cos(lo);
        return { x: cx + R * Math.cos(la) * Math.sin(lo), y: cy - R * (Math.cos(tilt) * Math.sin(la) * sgn - Math.sin(tilt) * Math.cos(la) * Math.cos(lo)), z };
      };
      const path = (pts: { x: number; y: number; z: number }[]) => {
        let pen = false;
        ctx!.beginPath();
        for (const p of pts) {
          if (p.z < 0) {
            pen = false;
            continue;
          }
          if (pen) ctx!.lineTo(p.x, p.y);
          else ctx!.moveTo(p.x, p.y);
          pen = true;
        }
        ctx!.stroke();
      };
      ctx!.globalAlpha = a;
      ctx!.fillStyle = "rgba(1,4,8,0.85)";
      ctx!.beginPath();
      ctx!.arc(cx, cy, R, 0, Math.PI * 2);
      ctx!.fill();
      line(CY, 0.5, 1.2);
      ctx!.beginPath();
      ctx!.arc(cx, cy, R, 0, Math.PI * 2);
      ctx!.stroke();
      line(CY, 0.13);
      for (let lat = -60; lat <= 75; lat += 15) path(Array.from({ length: 73 }, (_, i) => P(lat, i * 5)));
      for (let lon = 0; lon < 360; lon += 20) path(Array.from({ length: 37 }, (_, i) => P(-90 + i * 5, lon)));
      if (I > 0) {
        ctx!.globalCompositeOperation = "lighter";
        const redA = Math.max(0, (I - 0.45) / 0.55);
        for (const [lat, w] of [
          [64, 0.6],
          [67, 1],
          [70, 0.6],
        ] as const) {
          const pts = Array.from({ length: 121 }, (_, i) => P(lat - (I * 6 * (1 - w)) / 1, i * 3));
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            const q = pts[i - 1];
            if (p.z < 0 || q.z < 0) continue;
            const shimmer = 0.6 + 0.4 * Math.sin(i * 0.5 + t * 1.3 + lat);
            line(GR, (0.25 + 0.6 * I) * w * shimmer, 1 + 2 * I * w);
            ctx!.beginPath();
            ctx!.moveTo(q.x, q.y);
            ctx!.lineTo(p.x, p.y);
            ctx!.stroke();
            if (redA > 0 && lat === 64) {
              line(RD, redA * 0.4 * shimmer, 1);
              ctx!.beginPath();
              ctx!.moveTo(q.x, q.y - 3);
              ctx!.lineTo(p.x, p.y - 3);
              ctx!.stroke();
            }
          }
        }
        ctx!.globalCompositeOperation = "source-over";
      }
    }

    // Wireframe Sun → measured solar wind → Earth and its bow shock.
    function sun(a: number, dt: number) {
      const L = liveRef.current;
      const sx = W * 0.86;
      const sy = H * 0.16;
      const r = Math.min(W, H) * 0.09;
      const ex = W * 0.1;
      const ey = H * 0.8;
      const er = r * 0.24;
      ctx!.globalAlpha = a;
      // sun: limb, rotating dashed rings, radial ticks
      const glow = ctx!.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 3.2);
      glow.addColorStop(0, `rgba(${AM},0.16)`);
      glow.addColorStop(1, `rgba(${AM},0)`);
      ctx!.fillStyle = glow;
      ctx!.fillRect(sx - r * 4, sy - r * 4, r * 8, r * 8);
      line(AM, 0.8, 1.4);
      ctx!.beginPath();
      ctx!.arc(sx, sy, r, 0, Math.PI * 2);
      ctx!.stroke();
      for (const [k, dir] of [
        [1.5, 1],
        [2.1, -1],
      ] as const) {
        ctx!.save();
        ctx!.setLineDash([4, 6]);
        ctx!.lineDashOffset = -t * 6 * dir;
        line(AM, 0.35);
        ctx!.beginPath();
        ctx!.arc(sx, sy, r * k, 0, Math.PI * 2);
        ctx!.stroke();
        ctx!.restore();
      }
      line(AM, 0.3);
      ctx!.beginPath();
      for (let i = 0; i < 48; i++) {
        const ang = (i / 48) * Math.PI * 2 + t * 0.02;
        const l = i % 4 === 0 ? 1.35 : 1.18;
        ctx!.moveTo(sx + Math.cos(ang) * r * 1.05, sy + Math.sin(ang) * r * 1.05);
        ctx!.lineTo(sx + Math.cos(ang) * r * l, sy + Math.sin(ang) * r * l);
      }
      ctx!.stroke();
      // earth + bow shock + magnetotail
      const toSun = Math.atan2(sy - ey, sx - ex);
      const bow = er * 4.4;
      line(CY, 0.55);
      ctx!.beginPath();
      ctx!.arc(ex, ey, bow, toSun - 1.25, toSun + 1.25);
      ctx!.stroke();
      line(CY, 0.2);
      ctx!.beginPath();
      for (const s of [-1, 1]) {
        ctx!.moveTo(ex + Math.cos(toSun + s * 1.25) * bow, ey + Math.sin(toSun + s * 1.25) * bow);
        ctx!.lineTo(
          ex - Math.cos(toSun) * bow * 3 + Math.cos(toSun + (s * Math.PI) / 2) * bow * 0.9,
          ey - Math.sin(toSun) * bow * 3 + Math.sin(toSun + (s * Math.PI) / 2) * bow * 0.9,
        );
      }
      ctx!.stroke();
      line(CY, 0.85, 1.2);
      ctx!.beginPath();
      ctx!.arc(ex, ey, er, 0, Math.PI * 2);
      ctx!.stroke();
      // measured solar wind
      if (L.speed == null || L.density == null) {
        parts = [];
        return;
      }
      const n = Math.max(30, Math.min(220, Math.round(L.density * 16)));
      const dir = Math.atan2(ey - sy, ex - sx);
      const dist = Math.hypot(ex - sx, ey - sy) - bow;
      const pxs = (L.speed / 400) * W * 0.1;
      const r2 = rng(parts.length + 1);
      while (parts.length < n) parts.push({ th: dir + (r2() - 0.5) * 0.8, d: r * 1.2 + r2() * dist, v: 0.8 + r2() * 0.4 });
      if (parts.length > n) parts.length = n;
      for (const p of parts) {
        p.d += pxs * p.v * dt;
        if (p.d > dist / Math.cos(p.th - dir)) {
          p.d = r * 1.2;
          p.th = dir + (Math.random() - 0.5) * 0.8;
        }
        const fade = Math.min(1, (p.d - r) / (r * 0.8)) * Math.max(0, 1 - p.d / (dist * 1.1));
        const x = sx + Math.cos(p.th) * p.d;
        const y = sy + Math.sin(p.th) * p.d;
        const len = 3 + pxs * 0.05;
        line(CY, 0.7 * fade, 1);
        ctx!.beginPath();
        ctx!.moveTo(x, y);
        ctx!.lineTo(x - Math.cos(p.th) * len, y - Math.sin(p.th) * len);
        ctx!.stroke();
      }
    }

    const layer = (s: Scene, a: number, dt: number) => {
      if (a <= 0.001) return;
      if (s === "sky") sky(a);
      else if (s === "earth") earth(a);
      else sun(a, dt);
      ctx.globalAlpha = 1;
    };

    const frame = (dt: number) => {
      const target = sceneRef.current;
      if (target !== to) {
        from = to;
        to = target;
        fadeAt = clock;
      }
      const k = Math.min(1, (clock - fadeAt) / FADE_MS);
      const e = k * k * (3 - 2 * k);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, W, H);
      drawStars();
      if (k < 1 && from !== to) layer(from, 1 - e, dt);
      layer(to, k < 1 && from !== to ? e : 1, dt);
    };

    const still = () => reduce.matches || document.documentElement.dataset.motion === "off";

    const loop = (now: number) => {
      raf = 0;
      if (document.hidden || still()) return;
      if (now - last >= FRAME_MS) {
        const dt = Math.min(0.1, (now - (last || now)) / 1000);
        last = now;
        t += dt;
        clock = now;
        frame(dt);
      }
      raf = requestAnimationFrame(loop);
    };

    const kick = () => {
      if (still()) {
        clock = performance.now() + FADE_MS;
        fadeAt = -FADE_MS;
        from = to = sceneRef.current;
        frame(0);
        return;
      }
      if (!raf && !document.hidden) {
        last = 0;
        raf = requestAnimationFrame(loop);
      }
    };
    redrawRef.current = kick;

    resize();
    kick();
    const onResize = () => {
      resize();
      if (still()) kick();
    };
    addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", kick);
    reduce.addEventListener("change", kick);
    const mo = new MutationObserver(kick);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    return () => {
      cancelAnimationFrame(raf);
      redrawRef.current = () => {};
      removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", kick);
      reduce.removeEventListener("change", kick);
      mo.disconnect();
    };
  }, [disabled]);

  if (disabled) return null;

  const hm = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(11, 16) + " UTC" : "");
  const caption =
    scene === "sun"
      ? live.speed != null && live.density != null
        ? `Solar wind ${Math.round(live.speed)} km/s · ${live.density.toFixed(1)} p/cm³ · ${hm(live.windTime)}`
        : "Solar wind data unavailable, so no wind is drawn"
      : live.power != null
        ? `Aurora power ${Math.round(live.power)} GW (${live.hemi === "N" ? "north" : "south"}) · ${hm(live.powerTime)}`
        : "Aurora power unavailable, so no aurora is drawn";

  return (
    <>
      <canvas ref={ref} className="backdrop" aria-hidden="true" />
      <div className={`backdrop-ctl ${scrolling ? "is-scrolling" : ""}`}>
        <span
          className="backdrop-cap"
          title="The animated background behind this page is drawn from live data: the aurora follows NOAA's hemispheric auroral power, the solar-wind particles follow the measured wind speed and density. Pause stops all motion on the site."
        >
          <span className="backdrop-live" aria-hidden="true" />
          Background<span className="backdrop-detail"> · {caption}</span>
        </span>
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          aria-pressed={paused}
          aria-label={paused ? "Play background animation" : "Pause background animation"}
        >
          <Icon name={paused ? "play" : "pause"} size={12} />
        </button>
      </div>
    </>
  );
}
