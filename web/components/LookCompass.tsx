"use client";

import { useEffect, useRef, useState } from "react";
import { compass16, turn, type LookTarget } from "@/lib/compass";
import type { Moon } from "@/lib/types";

// "Where to look" (lib/compass). With a phone compass the dial turns so the
// green wedge shows where to face; without one it is a north-up dial. Phone
// compasses are rough and magnetic, so the target is a 45° wedge, not a needle.

type Live = "off" | "starting" | "on" | "unavailable" | "denied";
type OrientationEvt = DeviceOrientationEvent & { webkitCompassHeading?: number };

const WEDGE = 22.5; // half-width of the target wedge, degrees

function wedgePath(bearing: number, r0: number, r1: number) {
  const p = (a: number, r: number) => {
    const t = ((a - 90) * Math.PI) / 180;
    return `${100 + r * Math.cos(t)} ${100 + r * Math.sin(t)}`;
  };
  const a0 = bearing - WEDGE;
  const a1 = bearing + WEDGE;
  return `M${p(a0, r0)} L${p(a0, r1)} A${r1} ${r1} 0 0 1 ${p(a1, r1)} L${p(a1, r0)} A${r0} ${r0} 0 0 0 ${p(a0, r0)}Z`;
}

export function LookCompass({ target, moon }: { target: LookTarget; moon: Moon | null }) {
  const [live, setLive] = useState<Live>("off");
  const [heading, setHeading] = useState<number | null>(null);
  const smooth = useRef<{ x: number; y: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);

  const start = async () => {
    setLive("starting");
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    if (!DOE) return setLive("unavailable");
    try {
      if (typeof DOE.requestPermission === "function" && (await DOE.requestPermission()) !== "granted") return setLive("denied");
    } catch {
      return setLive("denied");
    }
    const push = (raw: number) => {
      const h = (raw + (screen.orientation?.angle ?? 0) + 360) % 360;
      // Low-pass on the unit circle (no jump at 359°→0°).
      const t = (h * Math.PI) / 180;
      const s = smooth.current ?? { x: Math.cos(t), y: Math.sin(t) };
      s.x = s.x * 0.8 + Math.cos(t) * 0.2;
      s.y = s.y * 0.8 + Math.sin(t) * 0.2;
      smooth.current = s;
      setHeading(((Math.atan2(s.y, s.x) * 180) / Math.PI + 360) % 360);
      setLive("on");
    };
    const onAbs = (e: DeviceOrientationEvent) => e.alpha != null && push(360 - e.alpha);
    const onIOS = (e: OrientationEvt) => e.webkitCompassHeading != null && push(e.webkitCompassHeading);
    const abs = "ondeviceorientationabsolute" in window;
    if (abs) window.addEventListener("deviceorientationabsolute", onAbs as EventListener);
    else window.addEventListener("deviceorientation", onIOS as EventListener);
    const timer = setTimeout(() => setLive((l) => (l === "starting" ? "unavailable" : l)), 3000);
    stop.current = () => {
      clearTimeout(timer);
      window.removeEventListener("deviceorientationabsolute", onAbs as EventListener);
      window.removeEventListener("deviceorientation", onIOS as EventListener);
    };
  };

  const end = () => {
    stop.current?.();
    stop.current = null;
    smooth.current = null;
    setHeading(null);
    setLive("off");
  };

  const h = live === "on" && heading != null ? heading : 0;
  const t = target.compass === "overhead" ? null : turn(h, target.bearing);
  const instruction =
    live !== "on" || t == null
      ? null
      : Math.abs(t) <= WEDGE
        ? "You're facing it"
        : `Turn ${Math.round(Math.abs(t) / 5) * 5}° ${t < 0 ? "left" : "right"}`;
  const moonUp = moon && moon.altitude > 0;

  const say =
    target.kind === "pole"
      ? `No aurora in NOAA's model right now. When it comes, it shows first toward the magnetic pole: face ${target.compass} (${target.bearing}°).`
      : target.compass === "overhead"
        ? "The model puts aurora overhead: look up, then all around."
        : target.topElev != null && target.topElev < 0
          ? `Face ${target.compass} (${target.bearing}°). The nearest modeled aurora is ~${Math.round(target.km! / 10) * 10} km away, below your horizon from here — that's where it would rise first.`
          : `Face ${target.compass} (${target.bearing}°) and look low: its top is about ${Math.round(target.topElev!)}° above the horizon.`;

  return (
    <div className="look">
      <svg
        viewBox="0 0 200 200"
        className="look-dial"
        role="img"
        aria-label={`Compass. ${say}${moonUp ? ` Moon ${compass16(moon!.azimuth)}.` : ""}`}
      >
        <circle cx="100" cy="100" r="94" className="look-ring" />
        <g style={{ transform: `rotate(${-h}deg)`, transformOrigin: "100px 100px", transition: live === "on" ? "transform 120ms linear" : undefined }}>
          {Array.from({ length: 16 }, (_, i) => {
            const a = ((i * 22.5 - 90) * Math.PI) / 180;
            const major = i % 4 === 0;
            return (
              <line
                key={i}
                x1={100 + (major ? 80 : 86) * Math.cos(a)}
                y1={100 + (major ? 80 : 86) * Math.sin(a)}
                x2={100 + 92 * Math.cos(a)}
                y2={100 + 92 * Math.sin(a)}
                className={major ? "look-tick major" : "look-tick"}
              />
            );
          })}
          {target.compass !== "overhead" ? (
            <path d={wedgePath(target.bearing, 24, 92)} className={`look-wedge ${target.kind}`} />
          ) : (
            <circle cx="100" cy="100" r="60" className="look-wedge aurora" />
          )}
          {(["N", "E", "S", "W"] as const).map((l, i) => {
            const a = ((i * 90 - 90) * Math.PI) / 180;
            return (
              <text
                key={l}
                x={100 + 66 * Math.cos(a)}
                y={100 + 66 * Math.sin(a)}
                className={`look-label${l === "N" ? " n" : ""}`}
                style={{ transform: `rotate(${h}deg)`, transformOrigin: `${100 + 66 * Math.cos(a)}px ${100 + 66 * Math.sin(a)}px` }}
              >
                {l}
              </text>
            );
          })}
          {moon && (
            <circle
              cx={100 + 52 * Math.cos(((moon.azimuth - 90) * Math.PI) / 180)}
              cy={100 + 52 * Math.sin(((moon.azimuth - 90) * Math.PI) / 180)}
              r="6"
              className={moonUp ? "look-moon" : "look-moon down"}
            />
          )}
        </g>
        {live === "on" && <path d="M100 2 L107 16 L93 16Z" className="look-you" />}
        <circle cx="100" cy="100" r="3" className="look-you" />
      </svg>
      <div className="look-text">
        <span className="label">Where to look</span>
        {instruction && (
          <>
            <strong className="look-instr" aria-live="polite">
              {instruction}
            </strong>
            <span className="small faint">Hold the phone flat, top edge pointing ahead.</span>
          </>
        )}
        <span className="m">{say}</span>
        {moon && (
          <span className="m">
            {moonUp
              ? `Moon: ${compass16(moon.azimuth)}, ${Math.round(moon.altitude)}° up (white dot) — keep it out of your view if you can.`
              : "Moon below the horizon (hollow dot)."}
          </span>
        )}
        <div className="place-line" style={{ marginTop: 6 }}>
          {live === "on" || live === "starting" ? (
            <button className="button" type="button" onClick={end}>
              {live === "starting" ? "Starting compass…" : "Stop compass"}
            </button>
          ) : (
            <button className="button" type="button" onClick={start}>
              Use phone compass
            </button>
          )}
          {live === "unavailable" && <span className="small faint">No compass on this device — the dial shows north up.</span>}
          {live === "denied" && <span className="small faint">Motion access was declined; the dial shows north up.</span>}
        </div>
        <span className="provenance">
          Direction from NOAA&apos;s OVATION model. Phone compasses use magnetic north and are often 15° or more off — use it to face
          the right way, then scan the horizon.
        </span>
      </div>
    </div>
  );
}
