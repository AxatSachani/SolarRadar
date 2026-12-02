"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { auroraStrength } from "@/lib/backdrop";

// The live sky behind the dashboard. One scene per category tells a newcomer
// what the site is about before they read a word — Sun → solar wind → Earth's
// aurora oval → curtains over your horizon — and every moving quantity is
// driven by a real, timestamped measurement:
//   aurora curtains / oval  ← NOAA hemispheric auroral power (GW)
//   solar-wind particles    ← measured wind speed (km/s) and density (p/cm³)
// When a feed is missing, that element is simply not drawn and the caption
// says so (§2.1). Purely decorative otherwise: aria-hidden, pausable (WCAG
// 2.2.2), static under prefers-reduced-motion, off in red night-vision mode.

export type Scene = "sky" | "earth" | "sun";
export type BackdropLive = {
  power: number | null; // GW, the viewer's hemisphere
  powerTime: string | null;
  hemi: "N" | "S";
  speed: number | null;
  density: number | null;
  windTime: string | null;
};

const SCALE = 0.5; // render at half resolution; the sky is soft anyway
const FRAME_MS = 1000 / 30;
const FADE_MS = 900;
const MOTION_KEY = "sr.motion";

// Deterministic RNG so stars and ridges don't jump on resize.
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


function sprite(stops: [number, string][]) {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 128;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 128, 0, 0); // bottom → top
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 128);
  return c;
}

type Star = { x: number; y: number; r: number; a: number; tw: number; ph: number };
type Particle = { th: number; d: number; v: number };

export function Backdrop({ scene, live, disabled }: { scene: Scene; live: BackdropLive; disabled?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef(live);
  const sceneRef = useRef(scene);
  const redrawRef = useRef<() => void>(() => {});
  const [paused, setPaused] = useState(false);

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
    const buf = document.createElement("canvas");
    const b = buf.getContext("2d")!;
    const green = sprite([
      [0, "rgba(200,255,200,0.95)"],
      [0.04, "rgba(100,255,130,0.9)"],
      [0.22, "rgba(60,235,110,0.55)"],
      [0.6, "rgba(40,200,120,0.2)"],
      [1, "rgba(40,170,150,0)"],
    ]);
    const red = sprite([
      [0, "rgba(255,90,150,0)"],
      [0.35, "rgba(255,90,150,0.55)"],
      [0.7, "rgba(200,90,220,0.25)"],
      [1, "rgba(160,90,255,0)"],
    ]);

    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let H = 0;
    let stars: Star[] = [];
    let ridgeFar: number[] = [];
    let ridgeNear: number[] = [];
    let parts: Particle[] = [];
    let raf = 0;
    let last = 0;
    let t = 20; // seconds of animation time
    let from: Scene = sceneRef.current;
    let to: Scene = sceneRef.current;
    let fadeAt = -FADE_MS;
    let clock = 0;

    const resize = () => {
      W = Math.max(2, Math.ceil(innerWidth * SCALE));
      H = Math.max(2, Math.ceil(innerHeight * SCALE));
      cv.width = W;
      cv.height = H;
      buf.width = W;
      buf.height = H;
      const r = rng(7);
      const n = Math.min(260, Math.round((W * H) / 900));
      stars = Array.from({ length: n }, () => ({ x: r() * W, y: r() * H * 0.92, r: r() < 0.08 ? 1.1 : 0.6, a: 0.35 + r() * 0.6, tw: 0.6 + r() * 2.2, ph: r() * 6.3 }));
      const ridge = (seed: number, base: number, amp: number) => {
        const q = rng(seed);
        const k = [q() * 6, q() * 6, q() * 6];
        return Array.from({ length: Math.ceil(W / 4) + 2 }, (_, i) => {
          const u = (i * 4) / W;
          return H * (base - amp * (0.5 * Math.sin(u * 5.1 + k[0]) + 0.3 * Math.sin(u * 13.7 + k[1]) + 0.2 * Math.sin(u * 31 + k[2])));
        });
      };
      ridgeFar = ridge(3, 0.9, 0.07);
      ridgeNear = ridge(11, 0.96, 0.05);
      parts = [];
    };

    const strength = () => auroraStrength(liveRef.current.power);

    function base(a: number, s: Scene) {
      const g = ctx!.createLinearGradient(0, 0, 0, H);
      if (s === "sun") {
        g.addColorStop(0, "#120a26");
        g.addColorStop(0.5, "#0a0b26");
        g.addColorStop(1, "#050817");
      } else if (s === "earth") {
        g.addColorStop(0, "#030616");
        g.addColorStop(0.6, "#060b25");
        g.addColorStop(1, "#071634");
      } else {
        g.addColorStop(0, "#050a22");
        g.addColorStop(0.55, "#0a1540");
        g.addColorStop(0.86, "#0d2848");
        g.addColorStop(1, "#06182a");
      }
      ctx!.globalAlpha = a;
      ctx!.fillStyle = g;
      ctx!.fillRect(0, 0, W, H);
    }

    function drawStars() {
      for (const s of stars) {
        ctx!.globalAlpha = s.a * (0.65 + 0.35 * Math.sin(t * s.tw + s.ph));
        ctx!.fillStyle = "#dfe8ff";
        ctx!.fillRect(s.x, s.y, s.r, s.r);
      }
    }

    // Vertical-ray curtains, drawn to a buffer then composited at a capped
    // opacity so text over glass panels keeps AA contrast even in a storm.
    function curtains(a: number, I: number) {
      if (I <= 0) return;
      b.clearRect(0, 0, W, H);
      const hc = H * (0.16 + 0.42 * I);
      const redA = Math.max(0, (I - 0.45) / 0.55);
      const dx = 2;
      const sp = 0.5 + 0.9 * I;
      for (let c = 0; c < 3; c++) {
        const by = H * (0.6 + c * 0.07);
        for (let x = -dx; x < W + dx; x += dx) {
          const u = x / W;
          const y0 = by + H * 0.05 * Math.sin(u * 4.2 + t * 0.11 * sp + c * 1.7) + H * 0.025 * Math.sin(u * 11 - t * 0.23 * sp + c);
          const fold = 0.5 + 0.5 * Math.sin(u * 9 + t * 0.3 * sp + c * 2.3);
          const bright = (0.25 + 0.75 * fold * fold * fold) * (0.86 + 0.14 * Math.sin(x * 0.9 + t * 6));
          const h = hc * (0.55 + 0.45 * (0.5 + 0.5 * Math.sin(u * 7 - t * 0.17 * sp + c)));
          b.globalAlpha = bright * (0.75 - c * 0.18);
          b.drawImage(green, x, y0 - h, dx * 1.7, h);
          if (redA > 0) {
            b.globalAlpha = bright * redA * 0.7;
            b.drawImage(red, x, y0 - h * 1.55, dx * 1.7, h * 0.85);
          }
        }
      }
      ctx!.globalAlpha = a * (0.2 + 0.4 * I);
      ctx!.globalCompositeOperation = "lighter";
      ctx!.drawImage(buf, 0, 0);
      ctx!.globalCompositeOperation = "source-over";
    }

    function ridgeFill(ys: number[], col: string, a: number) {
      ctx!.globalAlpha = a;
      ctx!.fillStyle = col;
      ctx!.beginPath();
      ctx!.moveTo(0, H);
      ys.forEach((y, i) => ctx!.lineTo(i * 4, y));
      ctx!.lineTo(W, H);
      ctx!.closePath();
      ctx!.fill();
    }

    function sky(a: number) {
      const I = strength();
      // horizon airglow, tinted by the aurora when there is one
      const g = ctx!.createRadialGradient(W * 0.5, H * 1.05, 0, W * 0.5, H * 1.05, H * 0.9);
      g.addColorStop(0, `rgba(60,200,170,${0.1 + 0.25 * I})`);
      g.addColorStop(1, "rgba(60,200,170,0)");
      ctx!.globalAlpha = a;
      ctx!.fillStyle = g;
      ctx!.fillRect(0, 0, W, H);
      curtains(a, I);
      ridgeFill(ridgeFar, "#0a1533", a);
      ridgeFill(ridgeNear, "#03060f", a);
    }

    function earth(a: number) {
      const I = strength();
      const R = Math.max(W, H) * 1.05;
      const cx = W * 0.5;
      const cy = H * 0.7 + R;
      // atmosphere glow
      const ag = ctx!.createRadialGradient(cx, cy, R * 0.99, cx, cy, R * 1.05);
      ag.addColorStop(0, "rgba(90,170,255,0.3)");
      ag.addColorStop(0.3, "rgba(70,140,255,0.08)");
      ag.addColorStop(1, "rgba(70,150,255,0)");
      ctx!.globalAlpha = a;
      ctx!.fillStyle = ag;
      ctx!.fillRect(0, 0, W, H);
      const pg = ctx!.createRadialGradient(cx, cy - R * 0.4, R * 0.2, cx, cy, R);
      pg.addColorStop(0, "#020611");
      pg.addColorStop(0.85, "#061633");
      pg.addColorStop(1, "#0d2d5c");
      ctx!.fillStyle = pg;
      ctx!.beginPath();
      ctx!.arc(cx, cy, R, 0, Math.PI * 2);
      ctx!.fill();
      // the auroral oval on the limb, rays standing out from the surface
      if (I > 0) {
        b.clearRect(0, 0, W, H);
        const span = 0.6 + 0.1 * I;
        const L = H * (0.05 + 0.11 * I);
        const redA = Math.max(0, (I - 0.45) / 0.55);
        for (let th = -span; th <= span; th += 0.0035) {
          const ang = -Math.PI / 2 + th;
          const fold = 0.5 + 0.5 * Math.sin(th * 40 + t * 0.4);
          const bright = (0.3 + 0.7 * fold * fold) * (1 - Math.abs(th) / span) ** 0.6 * (0.85 + 0.15 * Math.sin(th * 900 + t * 5));
          const h = L * (0.6 + 0.4 * Math.sin(th * 23 - t * 0.25));
          b.setTransform(Math.cos(ang + Math.PI / 2), Math.sin(ang + Math.PI / 2), -Math.sin(ang + Math.PI / 2), Math.cos(ang + Math.PI / 2), cx + Math.cos(ang) * (R + H * 0.02), cy + Math.sin(ang) * (R + H * 0.02));
          b.globalAlpha = bright;
          b.drawImage(green, -1.5, -h, 3, h);
          if (redA > 0) {
            b.globalAlpha = bright * redA * 0.7;
            b.drawImage(red, -1.5, -h * 1.6, 3, h * 0.9);
          }
        }
        b.setTransform(1, 0, 0, 1, 0, 0);
        ctx!.globalAlpha = a * (0.45 + 0.4 * I);
        ctx!.globalCompositeOperation = "lighter";
        ctx!.drawImage(buf, 0, 0);
        ctx!.globalCompositeOperation = "source-over";
      }
    }

    function sun(a: number, dt: number) {
      const L = liveRef.current;
      const sx = W * 0.86;
      const sy = H * 0.14;
      const r = Math.min(W, H) * 0.1;
      const ex = W * 0.1;
      const ey = H * 0.8;
      const er = r * 0.22;
      // glow + slowly turning corona streamers
      const gl = ctx!.createRadialGradient(sx, sy, r * 0.5, sx, sy, r * 6);
      gl.addColorStop(0, "rgba(255,190,110,0.35)");
      gl.addColorStop(0.3, "rgba(255,140,80,0.1)");
      gl.addColorStop(1, "rgba(255,120,80,0)");
      ctx!.globalAlpha = a;
      ctx!.fillStyle = gl;
      ctx!.fillRect(0, 0, W, H);
      ctx!.fillStyle = "rgba(255,200,130,0.07)";
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + t * 0.015 + Math.sin(i * 3.1) * 0.2;
        const len = r * (2.2 + 1.2 * Math.sin(i * 1.7 + t * 0.2));
        const w = 0.07 + 0.05 * Math.sin(i * 2.3);
        ctx!.beginPath();
        ctx!.moveTo(sx + Math.cos(ang - w) * r, sy + Math.sin(ang - w) * r);
        ctx!.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
        ctx!.lineTo(sx + Math.cos(ang + w) * r, sy + Math.sin(ang + w) * r);
        ctx!.fill();
      }
      const dg = ctx!.createRadialGradient(sx - r * 0.2, sy - r * 0.2, r * 0.1, sx, sy, r);
      dg.addColorStop(0, "#fff6dc");
      dg.addColorStop(0.55, "#ffc565");
      dg.addColorStop(1, "#ff8a3c");
      ctx!.fillStyle = dg;
      ctx!.beginPath();
      ctx!.arc(sx, sy, r, 0, Math.PI * 2);
      ctx!.fill();

      // Earth and its bow shock, facing the Sun
      const toSun = Math.atan2(sy - ey, sx - ex);
      const bow = er * 4.2;
      ctx!.strokeStyle = "rgba(120,190,255,0.35)";
      ctx!.lineWidth = 1;
      ctx!.beginPath();
      ctx!.arc(ex, ey, bow, toSun - 1.2, toSun + 1.2);
      ctx!.stroke();
      const eg = ctx!.createRadialGradient(ex - er * 0.3, ey - er * 0.3, er * 0.1, ex, ey, er);
      eg.addColorStop(0, "#7cc4ff");
      eg.addColorStop(1, "#1d4f9a");
      ctx!.fillStyle = eg;
      ctx!.beginPath();
      ctx!.arc(ex, ey, er, 0, Math.PI * 2);
      ctx!.fill();

      // measured solar wind: speed sets the flow, density the count
      if (L.speed == null || L.density == null) {
        parts = [];
        return;
      }
      const n = Math.max(30, Math.min(240, Math.round(L.density * 18)));
      const dir = Math.atan2(ey - sy, ex - sx);
      const dist = Math.hypot(ex - sx, ey - sy) - bow;
      const pxs = (L.speed / 400) * W * 0.11;
      const r2 = rng(parts.length + 1);
      while (parts.length < n) parts.push({ th: dir + (r2() - 0.5) * 0.9, d: r + r2() * dist, v: 0.8 + r2() * 0.4 });
      if (parts.length > n) parts.length = n;
      ctx!.lineWidth = 1;
      for (const p of parts) {
        p.d += pxs * p.v * dt;
        if (p.d > dist / Math.cos(p.th - dir)) {
          p.d = r;
          p.th = dir + (Math.random() - 0.5) * 0.9;
        }
        const len = Math.min(p.d - r, 4 + pxs * 0.06);
        const fade = Math.min(1, (p.d - r) / (r * 0.6)) * Math.max(0, 1 - p.d / (dist * 1.1));
        ctx!.globalAlpha = a * 0.75 * fade;
        ctx!.strokeStyle = "#ffd9a0";
        ctx!.beginPath();
        ctx!.moveTo(sx + Math.cos(p.th) * p.d, sy + Math.sin(p.th) * p.d);
        ctx!.lineTo(sx + Math.cos(p.th) * (p.d - len), sy + Math.sin(p.th) * (p.d - len));
        ctx!.stroke();
      }
    }

    const layer = (s: Scene, a: number, dt: number) => {
      if (a <= 0.001) return;
      if (s === "sky") sky(a);
      else if (s === "earth") earth(a);
      else sun(a, dt);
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
      ctx.fillStyle = "#050817";
      ctx.fillRect(0, 0, W, H);
      if (k < 1 && from !== to) base(1 - e, from);
      base(k < 1 && from !== to ? e : 1, to);
      ctx.globalAlpha = 1;
      drawStars();
      if (k < 1 && from !== to) layer(from, 1 - e, dt);
      layer(to, k < 1 && from !== to ? e : 1, dt);
      ctx.globalAlpha = 1;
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
        // a single finished frame: scene shown, no motion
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

  // Cursor spotlight on glass panels (mouse only; touch has no hover).
  useEffect(() => {
    if (disabled) return;
    const sel = ".panel, .sky-card, .night, .explore-card, .chain, .windstream";
    let el: HTMLElement | null = null;
    let ev: PointerEvent | null = null;
    let raf = 0;
    const apply = () => {
      raf = 0;
      if (!ev) return;
      const hit = ((ev.target as Element | null)?.closest?.(sel) as HTMLElement | null) ?? null;
      if (el && el !== hit) {
        el.style.removeProperty("--mx");
        el.style.removeProperty("--my");
      }
      el = hit;
      if (!hit) return;
      const r = hit.getBoundingClientRect();
      hit.style.setProperty("--mx", `${Math.round(ev.clientX - r.left)}px`);
      hit.style.setProperty("--my", `${Math.round(ev.clientY - r.top)}px`);
    };
    const on = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      ev = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    addEventListener("pointermove", on, { passive: true });
    return () => {
      removeEventListener("pointermove", on);
      cancelAnimationFrame(raf);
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
      <div className="backdrop-ctl">
        <span className="backdrop-cap" title="The animated sky behind this page is drawn from live data: aurora brightness follows NOAA's hemispheric auroral power, and the solar-wind particles follow the measured wind speed and density.">
          <span className="backdrop-live" aria-hidden="true" />
          Live sky<span className="backdrop-detail"> · {caption}</span>
        </span>
        <button type="button" onClick={() => setPaused(!paused)} aria-pressed={paused} aria-label={paused ? "Play background animation" : "Pause background animation"}>
          <Icon name={paused ? "play" : "pause"} size={12} />
        </button>
      </div>
    </>
  );
}
