"use client";

import { useEffect, useRef } from "react";
import type { Hour } from "@/lib/hourly";
import { fmtClock, zoneName } from "@/lib/format";
import { degC } from "@/lib/decision";

// Tonight, hour by hour (lib/hourly). Every cell carries text, not only
// colour (§2.7); "best" is the stated rule in lib/hourly.ts.
const LEVEL: Record<string, string> = { good: "good", possible: "possible", camera: "camera", unlikely: "low", daylight: "—" };
const SKY: Record<Hour["sky"], string> = { dark: "dark", twilight: "twilight", bright: "daylight" };

function SkyIcon({ sky, moonUp }: { sky: Hour["sky"]; moonUp: boolean | null }) {
  if (sky === "bright")
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <circle cx="10" cy="10" r="4" fill="#f5c76b" />
        <path
          d="M10 1.5v2.5M10 16v2.5M1.5 10H4M16 10h2.5M4 4l1.7 1.7M14.3 14.3 16 16M4 16l1.7-1.7M14.3 5.7 16 4"
          stroke="#f5c76b"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  if (sky === "twilight")
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path d="M4 13a6 6 0 0 1 12 0" fill="#c98a62" />
        <path d="M2 13.5h16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  return moonUp ? (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M14.5 12.8A6 6 0 0 1 7.2 5.5a6 6 0 1 0 7.3 7.3z" fill="#d6dbe6" />
    </svg>
  ) : (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M10 3l1.5 5.5L17 10l-5.5 1.5L10 17l-1.5-5.5L3 10l5.5-1.5z" fill="#9fb3d9" />
    </svg>
  );
}

export function HourStrip({ hours, nowMs, tz }: { hours: Hour[]; nowMs: number; tz?: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const bestIdx = hours.findIndex((h) => h.best);
  // Bring the best hour into view once (without moving the page).
  useEffect(() => {
    const el = ref.current;
    if (!el || bestIdx < 3) return;
    const li = el.children[bestIdx] as HTMLElement | undefined;
    if (li) el.scrollLeft = li.offsetLeft - el.clientWidth / 2 + li.clientWidth / 2;
  }, [bestIdx]);
  if (!hours.length) return null;
  const nowHour = Math.floor(nowMs / 3600_000) * 3600_000;
  const best = bestIdx >= 0 ? hours[bestIdx] : null;
  return (
    <div className="hours">
      <div className="hours-head">
        <span className="label">Tonight, hour by hour</span>
        <span className="small faint">
          {best ? `Best: ${fmtClock(best.time, tz)} ${zoneName(tz)}` : "No hour reaches what this place needs"} · times {zoneName(tz)}
        </span>
      </div>
      <ol className="hours-strip" ref={ref} tabIndex={0} aria-label="Tonight hour by hour; scroll sideways">
        {hours.map((h, idx) => {
          const isNow = Date.parse(h.time) === nowHour;
          const lvl = h.sky === "dark" && h.bin ? h.bin.level : "daylight";
          const label = `${fmtClock(h.time, tz)}: ${SKY[h.sky]}${h.moonUp ? ", Moon up" : ""}; ${h.bin ? `NOAA Kp ${h.bin.kp.toFixed(1)} (${h.bin.kind}), ${LEVEL[lvl]}` : "no Kp forecast"}; ${h.cloud != null ? `${h.cloud}% cloud` : "no cloud forecast"}${h.tempC != null ? `; ${degC(h.tempC)}` : ""}${h.best ? "; best hour" : ""}`;
          return (
            <li
              key={h.time}
              className={`hour sky-${h.sky}${h.best ? " best" : ""}${isNow ? " now" : ""}`}
              aria-label={label}
              style={{ ["--i" as string]: idx }}
            >
              <span className="hour-tag" aria-hidden="true">
                {h.best ? "Best" : isNow ? "Now" : ""}
              </span>
              <span className="hour-time" aria-hidden="true">
                {fmtClock(h.time, tz).slice(0, 2)}
              </span>
              <span className="hour-sky" aria-hidden="true">
                <SkyIcon sky={h.sky} moonUp={h.moonUp} />
              </span>
              <span className={`hour-kp lvl-${lvl}`} aria-hidden="true">
                <span className="bar" style={{ height: `${h.bin ? Math.max(6, (h.bin.kp / 9) * 100) : 0}%`, opacity: h.bin?.kind === "observed" ? 1 : 0.85 }} />
              </span>
              <span className="hour-kpv" aria-hidden="true">
                {h.bin ? h.bin.kp.toFixed(0) : "–"}
                <small>{h.sky === "dark" ? LEVEL[lvl] : h.sky === "twilight" ? "twilight" : "day"}</small>
              </span>
              <span className="hour-cloud" aria-hidden="true" style={{ ["--c" as string]: `${h.cloud ?? 0}%` }}>
                {h.cloud != null ? `${h.cloud}%` : "–"}
              </span>
              <span className="hour-temp" aria-hidden="true">
                {h.tempC != null ? degC(h.tempC).replace(" °C", "°") : "–"}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="provenance" style={{ marginTop: 6 }}>
        Bars: NOAA 3-hour Kp for this place (word = what it means here, only while dark). Cloud and temperature: Open-Meteo. Best = highest NOAA level while
        dark, then fewest clouds.
      </p>
    </div>
  );
}
