"use client";

import { useEffect, useRef } from "react";
import { Icon } from "./Icon";

// The Sun → L1 → Earth chain, animated from MEASURED values only:
//   particle speed   ∝ solar-wind speed (km/s, DSCOVR/ACE at L1)
//   particle count   ∝ proton density (p/cm³)
//   field arrows     = IMF direction in the By–Bz plane (GSM); green when Bz < 0
//   magnetopause glow ∝ Newell coupling; polar rings ∝ hemispheric power (GW)
// Nothing is drawn for a value we don't have. Paused off-screen; a still
// frame under prefers-reduced-motion. Speeds are scaled to fit the screen —
// the legend says so; the true travel time is printed separately.

type Props = {
  speed: number | null; // km/s
  density: number | null; // p/cm³
  bz: number | null; // nT GSM
  by: number | null; // nT GSM
  coupling: number | null; // Newell, ×1e3 units
  power: number | null; // GW, north
  arrivalMinutes: number | null;
  spacecraft?: string;
  stale: boolean;
};

type P = { x: number; y: number; v: number; a: number };

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

function color(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function SolarWindStream(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  useEffect(() => {
    live.current = props;
  });

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let raf = 0;
    let visible = true;
    let last = performance.now();
    let parts: P[] = [];
    let arrowPhase = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const oldW = W;
      const oldH = H;
      W = cv.clientWidth;
      H = cv.clientHeight;
      // Keep particles spread out when the size changes (rotation, resize),
      // instead of letting them all respawn at the Sun together.
      if (oldW > 0 && oldH > 0) {
        for (const q of parts) {
          q.x *= W / oldW;
          q.y *= H / oldH;
        }
      }
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    const geo = () => {
      const sunX = Math.max(34, W * 0.06);
      const earthX = W - Math.max(26, W * 0.05);
      const l1X = earthX - Math.max(48, W * 0.1);
      return { sunX, earthX, l1X, cy: H * 0.5, r: Math.max(20, Math.min(H * 0.36, W * 0.055)) };
    };

    const target = () => {
      const n = live.current.density;
      return n == null || live.current.speed == null ? 0 : Math.round(clamp(18 + n * 10, 18, 220) * clamp(W / 900, 0.45, 1.2));
    };
    const spawn = (anywhere: boolean): P => {
      const g = geo();
      return {
        x: anywhere ? g.sunX + Math.random() * (g.earthX - g.sunX) : g.sunX + g.r * 0.6,
        y: g.cy + (Math.random() - 0.5) * H * 0.62,
        v: 0.85 + Math.random() * 0.3,
        a: 0.35 + Math.random() * 0.5,
      };
    };

    const draw = (dt: number) => {
      const p = live.current;
      const g = geo();
      const text2 = color("--text-2", "#8b96aa");
      const line2 = color("--line-2", "#2a3448");
      const aur = color("--aurora", "#5ef0a0");
      const accent = color("--accent", "#7cc4ff");
      ctx.clearRect(0, 0, W, H);

      // Sun
      const sg = ctx.createRadialGradient(g.sunX - g.r * 0.6, g.cy, 0, g.sunX - g.r * 0.6, g.cy, g.r * 1.9);
      sg.addColorStop(0, "#fff3c4");
      sg.addColorStop(0.55, "#ffb347");
      sg.addColorStop(1, "rgba(255,122,26,0)");
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(g.sunX - g.r * 0.6, g.cy, g.r * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // Sun–Earth line and L1
      ctx.strokeStyle = line2;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(g.sunX + g.r, g.cy);
      ctx.lineTo(g.earthX - 20, g.cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = accent;
      ctx.beginPath();
      ctx.moveTo(g.l1X, g.cy - H * 0.36);
      ctx.lineTo(g.l1X, g.cy + H * 0.36);
      ctx.stroke();

      // Particles: speed ∝ measured km/s (400 km/s ≈ 110 px/s at 900 px wide).
      const pxPerS = p.speed == null ? 0 : (p.speed / 400) * 110 * clamp(W / 900, 0.5, 1.3);
      const want = target();
      while (parts.length < want) parts.push(spawn(parts.length < want * 0.9 && dt === 0));
      if (parts.length > want) parts.length = want;
      const fast = p.speed != null && p.speed >= 600;
      ctx.fillStyle = fast ? "#ffd29a" : "#e9eefc";
      for (const q of parts) {
        q.x += pxPerS * q.v * dt;
        if (q.x > g.earthX - 22) Object.assign(q, spawn(false));
        // Deflected around Earth's magnetosphere in the last stretch.
        const toE = g.earthX - q.x;
        const dy = q.y - g.cy;
        const bend = toE < 90 ? ((90 - toE) / 90) * Math.sign(dy || 1) * 0.6 : 0;
        q.y += bend * pxPerS * dt * 0.35;
        ctx.globalAlpha = q.a * (q.x < g.sunX + g.r * 1.2 ? 0.4 : 1);
        // Streak length ∝ speed: faster wind reads as faster even when still.
        const streak = clamp(pxPerS * 0.06 * q.v, 1.6, 14);
        ctx.fillRect(q.x - streak, q.y, streak, 1.4);
      }
      ctx.globalAlpha = 1;

      // IMF arrows riding with the wind: direction = (By, Bz), green if south.
      if (p.bz != null) {
        arrowPhase = (arrowPhase + pxPerS * dt) % 120;
        const ang = Math.atan2(-(p.bz ?? 0), p.by ?? 0); // canvas y grows down
        const len = clamp(Math.hypot(p.by ?? 0, p.bz) * 2.2, 8, 22);
        ctx.strokeStyle = p.bz < 0 ? aur : text2;
        ctx.lineWidth = 1.6;
        for (let x = g.sunX + g.r * 1.5 + arrowPhase; x < g.earthX - 40; x += 120) {
          const cx = x;
          const cy = g.cy - H * 0.3;
          const ex = cx + Math.cos(ang) * len;
          const ey = cy + Math.sin(ang) * len;
          ctx.beginPath();
          ctx.moveTo(cx - Math.cos(ang) * len * 0.3, cy - Math.sin(ang) * len * 0.3);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - Math.cos(ang - 0.5) * 6, ey - Math.sin(ang - 0.5) * 6);
          ctx.lineTo(ex - Math.cos(ang + 0.5) * 6, ey - Math.sin(ang + 0.5) * 6);
          ctx.closePath();
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fill();
        }
        ctx.lineWidth = 1;
      }

      // Earth, magnetopause (∝ coupling) and polar aurora (∝ hemispheric power)
      const c = p.coupling == null ? 0 : clamp(p.coupling / 20, 0.05, 1);
      ctx.strokeStyle = aur;
      ctx.globalAlpha = 0.15 + c * 0.7;
      ctx.lineWidth = 1 + c * 3;
      ctx.beginPath();
      ctx.arc(g.earthX + 6, g.cy, 34, Math.PI * 0.62, Math.PI * 1.38);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
      ctx.fillStyle = "#2b5fa0";
      ctx.beginPath();
      ctx.arc(g.earthX, g.cy, 12, 0, Math.PI * 2);
      ctx.fill();
      if (p.power != null) {
        const pw = clamp(p.power / 100, 0.08, 1);
        const pulse = reduce ? 1 : 0.85 + 0.15 * Math.sin(performance.now() / 700);
        ctx.strokeStyle = aur;
        ctx.globalAlpha = pw * pulse;
        ctx.lineWidth = 2 + pw * 2;
        ctx.beginPath();
        ctx.ellipse(g.earthX, g.cy - 11, 6, 2.2, 0, 0, Math.PI * 2);
        ctx.ellipse(g.earthX, g.cy + 11, 6, 2.2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1;
      }

      // Labels
      ctx.fillStyle = text2;
      ctx.font = `${W < 500 ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "center";
      ctx.fillText("Sun", g.sunX - g.r * 0.2, H - 6);
      ctx.fillText("Earth", g.earthX, H - 6);
      ctx.fillStyle = accent;
      ctx.fillText(`L1${p.spacecraft ? ` · ${p.spacecraft}` : ""}`, g.l1X, 12);
      if (p.arrivalMinutes != null) {
        ctx.fillStyle = text2;
        ctx.fillText(`≈${Math.round(p.arrivalMinutes)} min →`, (g.l1X + g.earthX) / 2, g.cy + H * 0.36 + 4);
      }
      if (p.speed == null) {
        ctx.fillStyle = text2;
        ctx.fillText("Solar wind data unavailable", (g.sunX + g.l1X) / 2, g.cy - 6);
      }
    };

    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      draw(dt);
      if (visible && !reduce) raf = requestAnimationFrame(frame);
    };
    draw(0); // populate + first still frame
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible && !reduce) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    io.observe(cv);
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else if (visible && !reduce) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    // Redraw the still frame when values change under reduced motion.
    const still = reduce ? setInterval(() => draw(0), 30_000) : 0;
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      if (still) clearInterval(still);
      parts = [];
    };
  }, []);

  const p = props;
  const label = `Animated Sun–to–Earth diagram from measured data: solar wind ${p.speed != null ? `${Math.round(p.speed)} km/s` : "unavailable"}, density ${
    p.density != null ? `${p.density.toFixed(1)} per cm³` : "unavailable"
  }, Bz ${p.bz != null ? `${p.bz.toFixed(1)} nT (${p.bz < 0 ? "south" : "north"})` : "unavailable"}${
    p.arrivalMinutes != null ? `, reaching Earth in about ${Math.round(p.arrivalMinutes)} minutes` : ""
  }.`;

  return (
    <figure className="windstream">
      <canvas ref={ref} role="img" aria-label={label} />
      <figcaption className="windstream-key">
        <span>
          <i className="k-dot" /> particles: speed ∝ {p.speed != null ? `${Math.round(p.speed)} km/s` : "—"}, number ∝{" "}
          {p.density != null ? `${p.density.toFixed(1)} p/cm³` : "—"}
        </span>
        <span>
          <i className={`k-arrow${p.bz != null && p.bz < 0 ? " south" : ""}`} /> field direction (By, Bz)
          {p.bz != null ? `: Bz ${p.bz.toFixed(1)} nT ${p.bz < 0 ? "south" : "north"}` : ""}
        </span>
        <span>
          <i className="k-ring" /> glow at Earth: coupling {p.coupling != null ? p.coupling.toFixed(1) : "—"} · aurora power{" "}
          {p.power != null ? `${Math.round(p.power)} GW` : "—"}
        </span>
        <span className="faint">
          Motion is scaled to fit; distances not to scale.
          {p.stale && (
            <>
              {" "}
              <Icon name="warn" size={12} /> Some measurements are out of date.
            </>
          )}
        </span>
      </figcaption>
    </figure>
  );
}
