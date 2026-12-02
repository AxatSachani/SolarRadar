"use client";

import type { AuroraPointResponse, Now, OutlookResponse, SightingCell } from "@/lib/types";
import { fmtClock, formatLat, formatLon, formatUTC, kpThirds, nightName, relativeTime, zoneName } from "@/lib/format";
import { PLACES } from "@/lib/places";
import type { SelectedPlace } from "./TopBar";
import { AlertButton } from "./AlertButton";
import { ShareButton, placeShare } from "./ShareButton";
import { WatchMode } from "./WatchMode";
import { TonightCall } from "./TonightCall";
import { decide, degC } from "@/lib/decision";

/** Rounded with a true minus sign: "−23". */
const degNum = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${Math.abs(Math.round(n))}`;
import { tonightHours } from "@/lib/hourly";
import { HourStrip } from "./HourStrip";
import { LookCompass } from "./LookCompass";
import { SightingButton } from "./SightingButton";
import { INTENSITY, nearSummary } from "@/lib/sightings";
import { lookTarget } from "@/lib/compass";
import { SkyView } from "./SkyView";
import { MoonIcon } from "./ui";
import { cameraAdvice, shotPlan } from "@/lib/camera";
import { nearestAurora } from "@/lib/sky";
import { bestNightIndex } from "@/lib/nights";
import { useMemo, type ReactNode } from "react";
import { briefing } from "@/lib/briefing";
import { Icon, type IconName } from "./Icon";
import { VerdictRadar } from "./VerdictRadar";
import { placeLine, placeName, samePlace } from "@/lib/placeLabel";

const LEVEL_WORD: Record<string, string> = {
  likely: "Likely now",
  possible: "Possible now",
  low: "Low chance",
  unlikely: "Unlikely now",
  not_now: "Too bright now",
};

export function SkyPanel({
  place,
  point,
  outlook,
  data,
  cells,
  theme,
  now,
  onLocate,
  onPlace,
  geoMsg,
  setRed,
  gridMeta,
  sightings = null,
  onReported,
  side = null,
  home = null,
  onUseHome = () => {},
}: {
  place: SelectedPlace | null;
  point: AuroraPointResponse | null;
  outlook: OutlookResponse | null;
  data: Now;
  cells: Uint8Array | null;
  theme: "night" | "red";
  now: Date | null;
  onLocate: () => void;
  onPlace: (p: SelectedPlace) => void;
  geoMsg: string | null;
  setRed: () => void;
  gridMeta: { status: string; forecastTime: string | null } | null;
  /** Visitor reports, last 3 h (unverified). */
  sightings?: SightingCell[] | null;
  onReported?: () => void;
  /** The live map module, pinned in the side column next to the answer. */
  side?: ReactNode;
  /** The device's saved location, to offer "show my location" (D-049). */
  home?: SelectedPlace | null;
  onUseHome?: () => void;
}) {
  // How far the aurora is right now (model cells, not a guess). Two full-grid
  // scans: memoized on the grid and place.
  const near = useMemo(
    () => (cells && place ? { n10: nearestAurora(cells, place.lat, place.lon, 10), n30: nearestAurora(cells, place.lat, place.lon, 30) } : null),
    [cells, place],
  );
  if (!place)
    return (
      <>
        <Welcome onLocate={onLocate} onPlace={onPlace} geoMsg={geoMsg} data={data} />
        {side}
      </>
    );

  const v = point?.verdict ?? null;
  const local = point?.local ?? null;
  const tz = place.tz ?? outlook?.timezone;
  const zn = zoneName(tz, now ?? undefined);
  const kpNow = data.kpEstimate.latest?.kp ?? null;
  const tonight = outlook?.nights[0] ?? null;
  const bi = outlook ? bestNightIndex(outlook.nights, outlook.clouds?.nights ?? null) : -1;
  const best = bi >= 0 && outlook && !["unlikely", "daylight"].includes(outlook.nights[bi].best!.level) ? outlook.nights[bi] : undefined;

  // Cloud cover for the current hour, if the forecast covers it.
  const cloudNow = (() => {
    const hrs = outlook?.clouds?.hours;
    if (!hrs || !now) return null;
    const t = now.getTime();
    return hrs.find((h) => t >= Date.parse(h.time) && t < Date.parse(h.time) + 3600_000) ?? null;
  })();

  const near10 = near?.n10 ?? null;
  const near30 = near?.n30 ?? null;
  const sameCell = near10 && near30 && near10.lat === near30.lat && near10.lon === near30.lon;

  const need = local?.kpNeeded ?? outlook?.kpNeeded ?? null;
  const hours = outlook && now ? tonightHours(now.getTime(), outlook.nights[0] ?? null, outlook.clouds?.hours ?? [], place.lat, place.lon) : [];
  const bestHour = hours.find((h) => h.best) ?? null;
  const sightNear = sightings && now ? nearSummary(sightings, place.lat, place.lon, 300, 3600_000, now.getTime()) : null;
  const bestStr = bestHour ? `${fmtClock(bestHour.time, tz)} ${zn}` : null;
  const call = outlook
    ? decide(v, outlook.nights[0] ?? null, cloudNow?.total ?? null, outlook.clouds?.hours ?? [], need, tz, hours.find((h) => h.best) ?? null)
    : null;
  const reachable = local?.reachable ?? outlook?.reachable ?? true;
  const maxTonight = tonight?.maxKp ?? null;

  // At a glance: the four conditions that decide tonight, each rated in words
  // (good / so-so / poor) as well as colour — so the live verdict and
  // tonight's call never seem to contradict each other without a reason.
  type Tone = "good" | "mid" | "bad";
  const glance: { icon: IconName | "moon"; label: string; value: string; word: string; tone: Tone }[] = [];
  if (cloudNow)
    glance.push({
      icon: "cloud",
      label: "Cloud now",
      value: `${cloudNow.total}%`,
      word: cloudNow.total < 40 ? "clear enough" : cloudNow.total < 75 ? "partly cloudy" : "cloudy",
      tone: cloudNow.total < 40 ? "good" : cloudNow.total < 75 ? "mid" : "bad",
    });
  if (local)
    glance.push(
      local.darkNow
        ? {
            icon: "night",
            label: "Darkness",
            value: "Dark now",
            word: local.nextDarkEnd ? `until ${fmtClock(local.nextDarkEnd, tz)}` : "all night",
            tone: "good",
          }
        : local.nextDarkStart
          ? {
              icon: "night",
              label: "Darkness",
              value: `From ${fmtClock(local.nextDarkStart, tz)}`,
              word: `Sun ${degNum(local.sunElevation)}° now`,
              tone: "mid",
            }
          : { icon: "night", label: "Darkness", value: "No dark sky", word: "Sun stays above −12°", tone: "bad" },
    );
  if (local) {
    const up = local.moon.altitude > 0;
    const bright = local.moon.illumination > 0.6;
    glance.push({
      icon: "moon",
      label: "Moon",
      value: `${Math.round(local.moon.illumination * 100)}%`,
      word: !up ? "below horizon" : bright ? `up ${local.moon.altitude.toFixed(0)}° · washes out faint aurora` : `up ${local.moon.altitude.toFixed(0)}°`,
      tone: !up || local.moon.illumination < 0.3 ? "good" : bright ? "bad" : "mid",
    });
  }
  if (kpNow != null && need != null)
    glance.push({
      icon: "zap",
      label: "Activity",
      value: `Kp ${kpThirds(kpNow)}`,
      word: !reachable ? "needs more than 9 here" : kpNow >= need ? `enough here (needs ${kpThirds(need)})` : `needs ${kpThirds(need)} here`,
      tone: !reachable ? "bad" : kpNow >= need ? "good" : kpNow >= need - 1 ? "mid" : "bad",
    });
  const TONE_WORD: Record<Tone, string> = { good: "good", mid: "so-so", bad: "poor" };

  return (
    <div className="sky-card hud-console">
      <div className="hud-col hud-main">
        <section className="hud-mod mod-readout" aria-labelledby="verdict-heading" aria-live="polite">
          <div className="mod-head">
            <span>Primary readout</span>
            <span className="mod-meta">
              {gridMeta?.forecastTime ? `NOAA OVATION · ${new Date(gridMeta.forecastTime).toISOString().slice(11, 16)} UTC` : "NOAA OVATION"}
            </span>
          </div>
          <div className="readout-body">
            {v && <VerdictRadar overhead={v.overheadProbability} horizon={v.horizonProbability} level={v.level} time={gridMeta?.forecastTime ?? null} />}
            <div className="verdict-block">
              {v ? (
                <>
                  <span className={`verdict-level lvl-${v.level}`}>
                    <span className="dot" aria-hidden="true" />
                    {LEVEL_WORD[v.level] ?? v.level}
                  </span>
                  <h1 id="verdict-heading">{v.headline}</h1>
                </>
              ) : point?.status === "down" ? (
                <h1 id="verdict-heading">The aurora model is unavailable</h1>
              ) : (
                <h1 id="verdict-heading">Reading the sky over {placeName(place)}…</h1>
              )}
              <p className="place-sub">
                <Icon name="locate" size={13} /> {(place.via === "location" || samePlace(place, home)) && <span className="ps-tag">My location</span>}
                {placeLine(place)}
                {local && ` · magnetic ${local.geomagneticLat.toFixed(1)}°`}{" "}
                {placeShare(place).path.startsWith("/aurora/") && (
                  <a href={placeShare(place).path} className="place-link">
                    city page →
                  </a>
                )}
                {place.via === "location" || samePlace(place, home) ? null : home ? (
                  <button className="linkish" type="button" onClick={onUseHome} title={`Switch to ${placeName(home)}`}>
                    show my location ({placeName(home)})
                  </button>
                ) : (
                  <button className="linkish" type="button" onClick={onLocate}>
                    use my location
                  </button>
                )}
              </p>
              {v ? (
                <p className="reason">{v.reason}</p>
              ) : (
                point?.status === "down" && (
                  <p className="reason">No current OVATION run from NOAA. The verdict returns as soon as one arrives; the outlook below still works.</p>
                )
              )}
            </div>
          </div>
        </section>

        <div className="hud-mod mod-view">
          <div className="mod-head">
            <span>Optical · model sky</span>
            <span className="mod-meta">simulated from OVATION</span>
          </div>
          <SkyView cells={cells} lat={place.lat} lon={place.lon} local={local} theme={theme} />
        </div>

        <div className="hud-mod mod-call">
          {call && (
            <TonightCall d={call} action={<ShareButton place={place} call={call} best={bestStr} label="Share" className="button primary tonight-share" />} />
          )}
          <div className="action-bar" role="group" aria-label="Actions">
            <SightingButton place={place} dark={local ? local.sunElevation < -6 : false} call={call} onReported={onReported} />
            <WatchMode level={v?.level ?? null} headline={v?.headline ?? null} setRed={setRed} />
            {!call && <ShareButton place={place} call={null} />}
          </div>
          <div className="alert-slot">
            <AlertButton place={place} />
          </div>
        </div>

        {now && (
          <div className="hud-mod mod-timeline">
            <HourStrip hours={hours} nowMs={now.getTime()} tz={tz} />
          </div>
        )}
      </div>

      <div className="hud-col hud-side">
        {side}
        {(glance.length > 0 || (sightNear && sightNear.count > 0)) && (
          <div className="hud-mod mod-status">
            <div className="mod-head">
              <span>Conditions</span>
              <span className="mod-meta">{placeName(place)}</span>
            </div>
            {glance.length > 0 && (
              <ul className="glance" aria-label="Conditions at a glance">
                {glance.map((g) => (
                  <li key={g.label} className={`glance-item t-${g.tone}`}>
                    <span className="glance-icon" aria-hidden="true">
                      {g.icon === "moon" && local ? (
                        <MoonIcon illumination={local.moon.illumination} waxing={local.moon.waxing} size={18} />
                      ) : (
                        <Icon name={g.icon as IconName} size={18} />
                      )}
                    </span>
                    <span className="glance-text">
                      <span className="glance-label">
                        {g.label} · <b>{TONE_WORD[g.tone]}</b>
                      </span>
                      <strong>{g.value}</strong>
                      <span className="glance-word">{g.word}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {sightNear && sightNear.count > 0 && (
              <p className="sighting-near" role="note">
                <Icon name="sparkles" size={14} /> {sightNear.count} visitor report{sightNear.count === 1 ? "" : "s"} within 300 km in the last hour
                {sightNear.strongest ? ` · strongest: ${INTENSITY[sightNear.strongest].label.toLowerCase()}` : ""}
                {sightNear.latest && now ? ` · latest ${relativeTime(sightNear.latest, now)}` : ""} <span className="faint">(unverified)</span>
              </p>
            )}
          </div>
        )}

        {v &&
          local &&
          (() => {
            const c = cameraAdvice(Math.max(v.overheadProbability, v.horizonProbability), local.moon.illumination, local.moon.altitude > 0, local.darkNow);
            const sp = shotPlan(c, lookTarget(near10, place.lat, place.lon), local.moon, kpNow);
            return (
              <section className="hud-mod mod-camera" aria-labelledby="camera-h">
                <div className="mod-head">
                  <span id="camera-h">Photograph it</span>
                  <span className="mod-meta">starting points · from tonight&apos;s model</span>
                </div>
                <dl className="cam-list">
                  <div>
                    <dt>Camera</dt>
                    <dd>
                      <strong>
                        ISO {c.iso} · {sp.seconds} s · f/2.8
                      </strong>
                      <span>widest lens, manual focus on a bright star, white balance {sp.whiteBalance}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Phone</dt>
                    <dd>{c.phone}</dd>
                  </div>
                  <div>
                    <dt>Point</dt>
                    <dd>{sp.point}</dd>
                  </div>
                  <div className={sp.moonInFrame ? "warn" : undefined}>
                    <dt>Moon</dt>
                    <dd>
                      {sp.moonInFrame && <Icon name="warn" size={12} />} {sp.moonText}
                    </dd>
                  </div>
                  {bestStr && (
                    <div>
                      <dt>When</dt>
                      <dd>Best hour tonight: {bestStr}</dd>
                    </div>
                  )}
                </dl>
                <p className="small muted" style={{ margin: "8px 0 0" }}>
                  {sp.fast ? "Fast-moving aurora: keep exposures to about 3 s so the rays stay sharp. " : ""}
                  {c.note}
                </p>
              </section>
            );
          })()}
      </div>

      <div className="facts">
        {cells && (
          <div className="fact fact-wide">
            <LookCompass target={lookTarget(near10, place.lat, place.lon)} moon={local?.moon ?? null} />
          </div>
        )}

        <div className="fact">
          <span className="label fact-label">
            Kp needed here
            <a className="learn-link" href="/learn/kp-index">
              What is Kp?
            </a>
          </span>
          {need != null ? (
            <>
              <span className="v">{reachable ? `≈ ${kpThirds(need)}` : "beyond 9"}</span>
              <div className="gauge" role="img" aria-label={`Kp now ${kpNow ?? "unknown"}; needed about ${need.toFixed(1)}`}>
                {kpNow != null && <span className="fill" style={{ width: `${(Math.min(9, kpNow) / 9) * 100}%` }} />}
                <span className="need" style={{ left: `${(Math.min(9, need) / 9) * 100}%` }} />
              </div>
              <div className="gauge-scale" aria-hidden="true">
                <span>0</span>
                <span>3</span>
                <span>5 G1</span>
                <span>7</span>
                <span>9</span>
              </div>
              <span className="m">
                Now {kpNow != null ? kpThirds(kpNow) : "—"} (estimate)
                {maxTonight != null && ` · tonight's forecast max ${kpThirds(maxTonight)}`}
              </span>
            </>
          ) : (
            <span className="m">—</span>
          )}
        </div>

        <div className="fact">
          <span className="label">Nearest aurora now</span>
          {near10 ? (
            <>
              <span className="v">{near10.km < 60 ? "Overhead" : `~${Math.round(near10.km / 10) * 10} km ${near10.compass}`}</span>
              <span className="m">
                nearest model cell ≥ 10% ({near10.prob}%, {Math.abs(near10.lat)}°{near10.lat >= 0 ? "N" : "S"})
                {near30 && !sameCell ? ` · ≥ 30%: ~${Math.round(near30.km / 10) * 10} km ${near30.compass}` : ""}
                {gridMeta?.forecastTime && ` · OVATION ${formatUTC(gridMeta.forecastTime, now ?? undefined)}`}
              </span>
              {gridMeta?.status === "stale" && (
                <span className="asof stale">
                  <Icon name="warn" size={12} /> Model run out of date
                </span>
              )}
            </>
          ) : (
            <span className="m">{cells ? "No cell reaches 10% anywhere right now" : "Loading the model…"}</span>
          )}
        </div>

        <div className="fact fact-wide">
          <span className="label">Weather now · Open-Meteo</span>
          {cloudNow ? (
            <div className="night-stats wx">
              <div className="ns">
                <span className="ns-l">
                  <Icon name="cloud" size={13} /> Cloud
                </span>
                <strong>{cloudNow.total}%</strong>
                <span className="ns-s">
                  low {cloudNow.low} · mid {cloudNow.mid} · high {cloudNow.high}%
                </span>
              </div>
              <div className="ns">
                <span className="ns-l">
                  <Icon name="thermo" size={13} /> Temperature
                </span>
                <strong>{cloudNow.tempC != null ? degC(cloudNow.tempC) : "—"}</strong>
                <span className="ns-s">{cloudNow.feelsC != null ? `feels ${degC(cloudNow.feelsC)}` : "feels-like n/a"}</span>
              </div>
              <div className="ns">
                <span className="ns-l">
                  <Icon name="wind" size={13} /> Wind
                </span>
                <strong>{cloudNow.windKmh != null ? `${Math.round(cloudNow.windKmh)} km/h` : "—"}</strong>
                <span className="ns-s">{cloudNow.gustKmh != null ? `gusts ${Math.round(cloudNow.gustKmh)} km/h` : " "}</span>
              </div>
              <div className="ns">
                <span className="ns-l">
                  <Icon name="droplet" size={13} /> Rain / snow
                </span>
                <strong>{cloudNow.precipProb != null ? `${cloudNow.precipProb}%` : "—"}</strong>
                <span className="ns-s">{cloudNow.visKm != null ? `visibility ${cloudNow.visKm} km` : "chance this hour"}</span>
              </div>
            </div>
          ) : (
            <span className="m">{outlook?.cloudsStatus === "unavailable" ? "Cloud forecast unavailable right now" : "Loading forecast…"}</span>
          )}
        </div>

        <a className="fact fact-wide fact-link" href="#plan">
          <span className="label">
            <Icon name="calendar" size={13} /> Best of the next 3 nights
          </span>
          <span className="m">
            {!outlook
              ? "Loading the 3-night outlook…"
              : best?.best
                ? `${nightName(best.date, outlook.nights[0].date)}, ${fmtClock(best.best.start, tz)}–${fmtClock(best.best.end, tz)} ${zn} · NOAA Kp ${kpThirds(best.best.kp)} (${best.best.kind})${outlook.clouds?.bins[best.best.start] != null ? ` · ${outlook.clouds.bins[best.best.start]}% cloud in that window` : ""}`
                : `No good window yet — NOAA's highest is Kp ${kpThirds(Math.max(0, ...outlook.nights.map((n) => n.maxKp)))}`}
          </span>
          <span className="fact-go" aria-hidden="true">
            Plan →
          </span>
        </a>
      </div>

      {v && (
        <p className="provenance sky-foot">
          NOAA OVATION model for {formatUTC(v.forecastTime, now ?? undefined)} (solar wind measured {formatUTC(v.observationTime, now ?? undefined)}).{" "}
          {v.overheadProbability}% overhead, {v.horizonProbability}% within ~550 km poleward. Modeled, not a promise.
          {point?.status === "stale" && (
            <strong style={{ color: "var(--warn)" }}>
              {" "}
              <Icon name="warn" size={14} /> The model run is out of date.
            </strong>
          )}
        </p>
      )}
    </div>
  );
}

function Welcome({ onLocate, onPlace, geoMsg, data }: { onLocate: () => void; onPlace: (p: SelectedPlace) => void; geoMsg: string | null; data: Now }) {
  const kp = data.kpEstimate.latest?.kp;
  return (
    <div className="sky-card" aria-labelledby="verdict-heading">
      <div className="verdict-block" style={{ paddingBottom: 18 }}>
        <span className="label">Northern &amp; southern lights · live NOAA &amp; NASA data</span>
        <h1 id="verdict-heading" style={{ fontSize: "var(--step-4)" }}>
          Will you see the aurora tonight?
        </h1>
        <p className="reason" style={{ fontSize: "var(--step-1)" }}>
          SolarRadar reads the Sun, the solar wind and Earth&apos;s magnetic field in real time, then answers for your exact sky: whether aurora is likely,
          where to look, and the best hours in the next three nights — with darkness, moonlight and clouds taken into account.
        </p>
        <div className="place-line" style={{ marginTop: 20 }}>
          <button className="button primary" type="button" onClick={onLocate}>
            <Icon name="locate" /> Check my location
          </button>
          <span className="faint small">or search any town above, or pick:</span>
        </div>
        <div className="place-line" style={{ marginTop: 10 }}>
          {PLACES.slice(0, 8).map((p) => (
            <button key={p.label} className="button" type="button" onClick={() => onPlace(p)}>
              {p.label.split(",")[0]}
            </button>
          ))}
        </div>
        {geoMsg && (
          <p className="notice" role="status">
            {geoMsg}
          </p>
        )}
        <div className="brief" style={{ marginTop: 18 }}>
          <span className="label">Today in space weather</span>
          <p className="small" style={{ marginTop: 6 }}>
            {briefing(data, Date.now()).join(" ")}
          </p>
        </div>
        <p className="provenance" style={{ marginTop: 16 }}>
          Your location is rounded to ~100 km on your device before it is sent. No account, no tracking.
          {kp != null && ` Right now: estimated Kp ${kpThirds(kp)}.`}
        </p>
      </div>
    </div>
  );
}
