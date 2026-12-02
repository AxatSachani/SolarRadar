"use client";

import type { Night, OutlookResponse } from "@/lib/types";
import { fmtClock, fmtDay, kpThirds, nightName, zoneName } from "@/lib/format";
import { MoonIcon } from "./ui";
import { Icon } from "./Icon";
import { useResource } from "@/lib/useResource";
import { bestNightIndex, levelRank } from "@/lib/nights";
import { darkWeather, degC } from "@/lib/decision";

type StormDay = { date: string; minor: number; moderate: number; strong: number };

// Three nights, each a timeline from before dusk to after dawn. Three rows,
// all on one time axis: darkness (computed), NOAA 3-hour Kp bins against the
// Kp this place needs (rule of thumb, D-012), and hourly cloud cover
// (Open-Meteo). Forecast kinds are labeled; uncovered hours are left blank.

const W = 360;
const H = 132;
const PAD = { l: 4, r: 4 };
const ROW = { dark: [6, 14], kp: [26, 86], cloud: [96, 112] } as const;

const LEVEL_TEXT: Record<string, string> = {
  good: "Good chance",
  possible: "Possible",
  camera: "Camera only / lucky",
  unlikely: "Unlikely",
  daylight: "No darkness",
};

export function NightPlanner({
  outlook,
  placeTz,
  now,
  actions,
}: {
  outlook: OutlookResponse | null;
  placeTz?: string;
  now: Date | null;
  /** Save/share controls shown in the "best bet" banner. */
  actions?: React.ReactNode;
}) {
  const probs = useResource<{ status: string; issued: string | null; days: StormDay[] }>(outlook ? "/v1/space/stormprob" : null, { every: 30 * 60_000 });
  if (!outlook) return <p className="lede">Choose a place to plan the next three nights.</p>;
  if (outlook.nights.length === 0)
    return (
      <p className="unavailable" role="status">
        NOAA&apos;s Kp forecast is unavailable, so there is no outlook to show. It returns when the forecast feed recovers.
      </p>
    );
  const tz = placeTz ?? outlook.timezone;
  const cloudsBy = outlook.clouds?.nights ?? null;
  const bestIdx = bestNightIndex(outlook.nights, cloudsBy);
  return (
    <>
      <PlanPick outlook={outlook} bestIdx={bestIdx} tz={tz} actions={actions} />
      <div className="nights">
        {outlook.nights.map((n, i) => (
          <NightCard
            key={n.date}
            n={n}
            first={outlook.nights[0].date}
            need={outlook.kpNeeded}
            reachable={outlook.reachable}
            clouds={outlook.clouds}
            tz={tz}
            best={i === bestIdx && levelRank(n.best?.level ?? "") >= 2}
            now={now}
            storm={probs.data?.days.find((d) => n.darkStart && d.date === n.darkStart.slice(0, 10)) ?? null}
            stormState={probs.error && !probs.data ? "unavailable" : !probs.data ? "loading" : probs.data.status === "stale" ? "stale" : "ok"}
            stormIssued={probs.data?.issued ?? null}
          />
        ))}
      </div>
      <details className="howto chart-key">
        <summary>How to read these charts</summary>
        <div className="legend-row" style={{ marginTop: 8 }}>
          <span>
            <i style={{ background: "var(--text-3)" }} />
            dark sky (Sun below −12°)
          </span>
          <span>
            <i style={{ background: "var(--aurora)", height: 8 }} />
            Kp bin ≥ needed
          </span>
          <span>
            <i style={{ background: "var(--warn)", height: 8 }} />
            within 1 Kp (camera)
          </span>
          <span>
            <i style={{ background: "var(--line-2)", height: 8 }} />
            below
          </span>
          <span>
            <i style={{ borderTop: "2px dashed var(--text)", height: 0 }} />
            Kp needed here ≈ {outlook.reachable ? kpThirds(outlook.kpNeeded) : ">9"}
          </span>
          <span>
            <i style={{ background: "var(--text-2)", opacity: 0.5, height: 8 }} />
            cloud cover
          </span>
          <span>hollow bars = NOAA &quot;predicted&quot;, solid = &quot;estimated/observed&quot;</span>
        </div>
      </details>
      <p className="provenance" style={{ marginTop: 8 }}>
        Kp: NOAA SWPC 3-day forecast. Kp needed: rule of thumb from your magnetic latitude ({outlook.geomagneticLat.toFixed(1)}°), oval edge ≈ 66.5° − 2°·Kp.
        Darkness and Moon: computed. Clouds: {outlook.cloudsStatus === "ok" && outlook.clouds ? "Open-Meteo forecast" : "unavailable right now"}. Times in{" "}
        {tz ? `${tz.replace("_", " ")} (${zoneName(tz, now ?? undefined)})` : "your time zone"}.
      </p>
    </>
  );
}

function NightCard({
  n,
  first,
  need,
  reachable,
  clouds,
  tz,
  best,
  now,
  storm,
  stormState,
  stormIssued,
}: {
  n: Night;
  first: string;
  need: number;
  reachable: boolean;
  clouds: OutlookResponse["clouds"];
  tz?: string;
  best: boolean;
  now: Date | null;
  storm: StormDay | null;
  stormState: "ok" | "stale" | "loading" | "unavailable";
  stormIssued: string | null;
}) {
  // Time axis: an hour either side of darkness, else the bins' extent.
  const t0 = n.darkStart ? Date.parse(n.darkStart) - 3600_000 : Date.parse(n.bins[0].start);
  const t1 = n.darkEnd ? Date.parse(n.darkEnd) + 3600_000 : Date.parse(n.bins[n.bins.length - 1].end);
  const x = (t: number) => PAD.l + ((Math.min(t1, Math.max(t0, t)) - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const yKp = (kp: number) => ROW.kp[1] - (Math.min(9, kp) / 9) * (ROW.kp[1] - ROW.kp[0]);
  const cloudMean = clouds?.nights[n.date] ?? null;
  const cloudHours = clouds?.hours.filter((h) => Date.parse(h.time) + 3600_000 > t0 && Date.parse(h.time) < t1) ?? [];

  // Hour ticks every 3 h in local time.
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / 3600_000) * 3600_000; t <= t1; t += 3600_000) {
    const hh = Number(fmtClock(new Date(t).toISOString(), tz).slice(0, 2));
    if (hh % 3 === 0 && x(t) > 16 && x(t) < W - 16) ticks.push(t); // skip labels that would clip
  }

  const sentence = (() => {
    if (n.noDarkness) return "The Sun never gets low enough for a dark sky.";
    if (!reachable) return "Even a Kp 9 storm is unlikely to reach this far from the pole.";
    if (n.level === "unlikely") return `NOAA's highest forecast (Kp ${kpThirds(n.maxKp)}) is well below the ≈ ${kpThirds(need)} this place needs.`;
    const cloud =
      cloudMean != null && cloudMean >= 80
        ? ` But ${cloudMean}% cloud is forecast — you may not see it.`
        : cloudMean != null && cloudMean <= 30
          ? ` Mostly clear skies forecast (${cloudMean}%).`
          : "";
    const moon = n.moonIllumination > 0.7 && n.moonUpHours > n.darkHours / 2 ? " A bright Moon will wash out faint displays." : "";
    if (n.level === "camera") return `Close to the threshold: a phone camera on night mode may catch a glow low on the horizon.${cloud}${moon}`;
    return `Forecast activity reaches what this latitude needs.${cloud}${moon}`;
  })();

  const label = `${nightName(n.date, first)}: ${LEVEL_TEXT[n.level]}. ${sentence}`;
  const nowX = now && now.getTime() > t0 && now.getTime() < t1 ? x(now.getTime()) : null;

  return (
    <article className={`night ${best ? "best" : ""}`} aria-label={label}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <div>
          <h3>{nightName(n.date, first)}</h3>
          <span className="when">{n.darkStart ? `${fmtDay(n.darkStart, tz)} → ${n.darkEnd ? fmtDay(n.darkEnd, tz).slice(0, 3) : ""} morning` : n.date}</span>
        </div>
        <span className="night-badges">
          <span className={`verdict-level lvl-${n.level}`}>
            {best && <Icon name="star" size={12} />} {LEVEL_TEXT[n.level]}
          </span>
          {/* Activity says "good" but the sky may not: say so on the card. */}
          {cloudMean != null && cloudMean >= 75 && levelRank(n.level) >= 2 && (
            <span className="cloud-warn">
              <Icon name="cloud" size={11} /> {cloudMean}% cloud
            </span>
          )}
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="timeline" role="img" aria-label={`Timeline for ${nightName(n.date, first)}`}>
        {/* darkness row */}
        <rect x={PAD.l} y={ROW.dark[0]} width={W - PAD.l - PAD.r} height={ROW.dark[1] - ROW.dark[0]} fill="var(--line)" rx="2" />
        {n.darkStart && n.darkEnd && (
          <rect
            x={x(Date.parse(n.darkStart))}
            y={ROW.dark[0]}
            width={Math.max(1, x(Date.parse(n.darkEnd)) - x(Date.parse(n.darkStart)))}
            height={ROW.dark[1] - ROW.dark[0]}
            fill="var(--text-3)"
            rx="2"
          />
        )}
        {/* Kp rows */}
        <line x1={PAD.l} x2={W - PAD.r} y1={ROW.kp[1]} y2={ROW.kp[1]} stroke="var(--line-2)" />
        {n.bins.map((b) => {
          const bx = x(Date.parse(b.start)) + 1;
          const bw = Math.max(1, x(Date.parse(b.end)) - x(Date.parse(b.start)) - 2);
          const color = b.level === "good" || b.level === "possible" ? "var(--aurora)" : b.level === "camera" ? "var(--warn)" : "var(--line-2)";
          const hollow = b.kind === "predicted";
          return (
            <g key={b.start}>
              <rect
                x={bx}
                y={yKp(b.kp)}
                width={bw}
                height={Math.max(1, ROW.kp[1] - yKp(b.kp))}
                fill={hollow ? "transparent" : color}
                fillOpacity={b.level === "daylight" ? 0.35 : 0.85}
                stroke={color}
                strokeWidth={hollow ? 1.5 : 0}
              />
              {bw > 22 && (
                <text x={bx + bw / 2} y={yKp(b.kp) - 3} textAnchor="middle" style={{ fill: "var(--text-2)" }}>
                  {kpThirds(b.kp)}
                </text>
              )}
            </g>
          );
        })}
        {reachable && <line x1={PAD.l} x2={W - PAD.r} y1={yKp(need)} y2={yKp(need)} stroke="var(--text)" strokeDasharray="4 3" strokeWidth="1" />}
        {/* clouds row */}
        <rect x={PAD.l} y={ROW.cloud[0]} width={W - PAD.l - PAD.r} height={ROW.cloud[1] - ROW.cloud[0]} fill="var(--bg-raise)" />
        {cloudHours.map((h) => {
          const hx = x(Date.parse(h.time));
          const hw = Math.max(1, x(Date.parse(h.time) + 3600_000) - hx);
          return (
            <rect
              key={h.time}
              x={hx}
              y={ROW.cloud[0]}
              width={hw}
              height={ROW.cloud[1] - ROW.cloud[0]}
              fill="var(--text-2)"
              fillOpacity={(h.total / 100) * 0.75}
            >
              <title>{`${fmtClock(h.time, tz)}: ${h.total}% cloud`}</title>
            </rect>
          );
        })}
        {/* coverage limit */}
        {n.darkEnd && Date.parse(n.kpCoveredUntil) < Date.parse(n.darkEnd) && (
          <g>
            <line
              x1={x(Date.parse(n.kpCoveredUntil))}
              x2={x(Date.parse(n.kpCoveredUntil))}
              y1={ROW.kp[0]}
              y2={ROW.kp[1]}
              stroke="var(--text-3)"
              strokeDasharray="2 2"
            />
            <text x={x(Date.parse(n.kpCoveredUntil)) + 3} y={ROW.kp[0] + 8}>
              forecast ends
            </text>
          </g>
        )}
        {nowX != null && <line x1={nowX} x2={nowX} y1={0} y2={ROW.cloud[1]} stroke="var(--accent)" strokeWidth="1.5" />}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 4} textAnchor="middle">
            {fmtClock(new Date(t).toISOString(), tz)}
          </text>
        ))}
      </svg>

      <p className="small muted">{sentence}</p>

      {(() => {
        const w = clouds ? darkWeather(clouds.hours, n) : null;
        const stormSub =
          stormState === "loading"
            ? "loading…"
            : stormState === "unavailable"
              ? "unavailable right now"
              : storm
                ? `G2 ${storm.moderate}% · G3+ ${storm.strong}%${stormIssued ? ` · issued ${stormIssued.slice(11, 16)} UTC` : ""}${stormState === "stale" ? " · out of date" : ""}`
                : "beyond NOAA's 3-day forecast";
        return (
          <div className="night-stats">
            <div className="ns">
              <span className="ns-l">
                <Icon name="clock" size={13} /> Best window
              </span>
              <strong>{n.best && n.best.level !== "daylight" ? `${fmtClock(n.best.start, tz)}–${fmtClock(n.best.end, tz)}` : "—"}</strong>
              <span className="ns-s">{n.best && n.best.level !== "daylight" ? `Kp ${kpThirds(n.best.kp)} ${n.best.kind}` : "no dark window"}</span>
            </div>
            <div className="ns">
              <span className="ns-l">
                <Icon name="night" size={13} /> Dark sky
              </span>
              <strong>{n.darkStart && n.darkEnd ? `${n.darkHours} h` : "none"}</strong>
              <span className="ns-s">{n.darkStart && n.darkEnd ? `${fmtClock(n.darkStart, tz)}–${fmtClock(n.darkEnd, tz)}` : "Sun stays above −12°"}</span>
            </div>
            <div className="ns">
              <span className="ns-l">
                <Icon name="zap" size={13} /> Storm odds (NOAA)
              </span>
              <strong>{storm && stormState !== "unavailable" && stormState !== "loading" ? `G1 ${storm.minor}%` : "—"}</strong>
              <span className="ns-s">{stormSub}</span>
            </div>
            <div className="ns">
              <span className="ns-l">
                <Icon name="cloud" size={13} /> Clouds
              </span>
              <strong>{cloudMean != null ? `${cloudMean}%` : "—"}</strong>
              {cloudMean != null ? (
                <span className="ns-bar" aria-hidden="true">
                  <i
                    style={{
                      width: `${cloudMean}%`,
                      background:
                        cloudMean >= 85 ? "var(--text-2)" : cloudMean >= 50 ? "color-mix(in srgb, var(--text-2) 70%, var(--aurora))" : "var(--aurora)",
                    }}
                  />
                </span>
              ) : (
                <span className="ns-s">no forecast</span>
              )}
            </div>
            <div className="ns">
              <span className="ns-l">
                <Icon name="thermo" size={13} /> Out there
              </span>
              <strong>{w?.minTemp != null ? degC(w.minTemp) : "—"}</strong>
              <span className="ns-s">
                {w?.minTemp == null
                  ? "no forecast"
                  : [
                      w.minFeels != null && w.minFeels < w.minTemp - 2 ? `feels ${degC(w.minFeels)}` : null,
                      w.maxWind != null ? `wind ${Math.round(w.maxWind)} km/h` : null,
                      w.maxPrecip != null && w.maxPrecip >= 20 ? `${w.maxPrecip}% rain/snow` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "calm"}
              </span>
            </div>
            <div className="ns">
              <span className="ns-l">
                <MoonIcon illumination={n.moonIllumination} waxing={/waxing|first/.test(n.moonPhase)} size={13} /> Moon
              </span>
              <strong>{Math.round(n.moonIllumination * 100)}%</strong>
              <span className="ns-s">
                up {n.moonUpHours} h of {n.darkHours} h dark
              </span>
            </div>
          </div>
        );
      })()}
    </article>
  );
}

const ACTIVITY_ALL: Record<string, string> = {
  good: "activity is high enough",
  possible: "activity reaches a possible level",
  camera: "only camera-level activity",
};

// "Best bet": the one night to pick, with the reason in plain words and a
// quick cloud/Moon comparison. Same rule as everywhere (lib/nights).
function PlanPick({ outlook, bestIdx, tz, actions }: { outlook: OutlookResponse; bestIdx: number; tz?: string; actions?: React.ReactNode }) {
  const nights = outlook.nights;
  const cl = (n: Night) => outlook.clouds?.nights[n.date] ?? null;
  const b = bestIdx >= 0 ? nights[bestIdx] : null;
  const usable = b?.best && levelRank(b.best.level) >= 2;
  const reasons: string[] = [];
  if (b && usable) {
    const sameLevel = nights.filter((n) => n.best && n.best.level === b.best!.level).length;
    reasons.push(
      sameLevel === nights.length && nights.length > 1
        ? `${ACTIVITY_ALL[b.best!.level] ?? "similar activity"} on all ${nights.length} nights`
        : `the strongest forecast activity (Kp ${kpThirds(b.best!.kp)})`,
    );
    const cb = cl(b);
    const others = nights
      .filter((n) => n !== b)
      .map(cl)
      .filter((x): x is number => x != null);
    if (cb != null && others.length) {
      if (cb >= 85) reasons.push(`but ${cb}% cloud is forecast — heavy cloud every night`);
      else if (others.every((o) => o >= cb + 5)) reasons.push(`the clearest sky (${cb}% cloud vs ${others.map((o) => `${o}%`).join(" / ")})`);
      else reasons.push(`${cb}% cloud while dark`);
    }
    if (nights.length > 1 && nights.every((n) => n === b || n.moonIllumination >= b.moonIllumination))
      reasons.push(`the dimmest Moon (${Math.round(b.moonIllumination * 100)}%)`);
  }
  return (
    <section className={`plan-pick ${usable ? "" : "none"}`} aria-labelledby="plan-pick-h">
      <div className="pp-main">
        <span className="label">
          <Icon name="star" size={12} /> Best bet, next 3 nights
        </span>
        <h3 id="plan-pick-h">
          {b && usable && b.best ? `${nightName(b.date, nights[0].date)} · ${fmtClock(b.best.start, tz)}–${fmtClock(b.best.end, tz)}` : "No night stands out"}
        </h3>
        <p className="small">
          {b && usable
            ? `Why: ${reasons.join("; ")}.`
            : `NOAA's 3-day forecast doesn't reach what this place needs (Kp ≈ ${outlook.reachable ? kpThirds(outlook.kpNeeded) : ">9"}). The 4-week outlook below may.`}
        </p>
        {actions && <div className="pp-actions">{actions}</div>}
      </div>
      <ol className="pp-compare" aria-label="Nights compared">
        {nights.map((n, i) => {
          const c = cl(n);
          return (
            <li key={n.date} className={i === bestIdx && usable ? "on" : ""}>
              <span className="pp-name">
                {i === bestIdx && usable && <Icon name="star" size={11} />} {nightName(n.date, nights[0].date)}
              </span>
              <span className={`pp-level lvl-${n.level}`}>{LEVEL_TEXT[n.level]}</span>
              <span className="pp-cloud">
                <Icon name="cloud" size={12} />
                <span className="pp-bar" aria-hidden="true">
                  <i style={{ width: `${c ?? 0}%` }} />
                </span>
                <b>{c != null ? `${c}%` : "—"}</b>
              </span>
              <span className="pp-moon">
                <MoonIcon illumination={n.moonIllumination} waxing={/waxing|first/.test(n.moonPhase)} size={12} /> {Math.round(n.moonIllumination * 100)}%
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
