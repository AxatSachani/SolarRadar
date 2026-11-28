"use client";

import type { AuroraPointResponse, Now, OutlookResponse, SightingCell } from "@/lib/types";
import { fmtClock, formatLat, formatLon, formatUTC, kpThirds, nightName, relativeTime, zoneName } from "@/lib/format";
import { PLACES } from "@/lib/places";
import type { SelectedPlace } from "./TopBar";
import { AlertButton } from "./AlertButton";
import { ShareButton } from "./ShareButton";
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
import { cameraAdvice } from "@/lib/camera";
import { nearestAurora } from "@/lib/sky";
import { bestNightIndex } from "@/lib/nights";
import { useMemo } from "react";
import { briefing } from "@/lib/briefing";
import { Icon } from "./Icon";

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
}) {
  // How far the aurora is right now (model cells, not a guess). Two full-grid
  // scans: memoized on the grid and place.
  const near = useMemo(
    () => (cells && place ? { n10: nearestAurora(cells, place.lat, place.lon, 10), n30: nearestAurora(cells, place.lat, place.lon, 30) } : null),
    [cells, place],
  );
  if (!place) return <Welcome onLocate={onLocate} onPlace={onPlace} geoMsg={geoMsg} data={data} />;

  const v = point?.verdict ?? null;
  const local = point?.local ?? null;
  const tz = place.tz ?? outlook?.timezone;
  const zn = zoneName(tz, now ?? undefined);
  const kpNow = data.kpEstimate.latest?.kp ?? null;
  const tonight = outlook?.nights[0] ?? null;
  const bi = outlook ? bestNightIndex(outlook.nights) : -1;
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
  const call = outlook ? decide(v, outlook.nights[0] ?? null, cloudNow?.total ?? null, outlook.clouds?.hours ?? [], need, tz, hours.find((h) => h.best) ?? null) : null;
  const reachable = local?.reachable ?? outlook?.reachable ?? true;
  const maxTonight = tonight?.maxKp ?? null;

  return (
    <div className="sky-card" aria-labelledby="verdict-heading">
      <SkyView cells={cells} lat={place.lat} lon={place.lon} local={local} theme={theme} />
      <div className="verdict-block" aria-live="polite">
        {v ? (
          <>
            <span className={`verdict-level lvl-${v.level}`}>
              <span className="dot" aria-hidden="true" />
              {LEVEL_WORD[v.level] ?? v.level}
            </span>
            <h1 id="verdict-heading">{v.headline}</h1>
            <p className="reason">{v.reason}</p>
            {sightNear && sightNear.count > 0 && (
              <p className="sighting-near" role="note">
                <Icon name="sparkles" size={14} /> {sightNear.count} visitor report{sightNear.count === 1 ? "" : "s"} within 300 km in the last hour
                {sightNear.strongest ? ` · strongest: ${INTENSITY[sightNear.strongest].label.toLowerCase()}` : ""}
                {sightNear.latest && now ? ` · latest ${relativeTime(sightNear.latest, now)}` : ""} <span className="faint">(unverified)</span>
              </p>
            )}
            {call && (
              <TonightCall
                d={call}
                action={<ShareButton place={place} call={call} best={bestStr} label="Share" className="button primary tonight-share" />}
              />
            )}
            {now && <HourStrip hours={hours} nowMs={now.getTime()} tz={tz} />}
          </>
        ) : point?.status === "down" ? (
          <>
            <h1 id="verdict-heading">The aurora model is unavailable</h1>
            <p className="reason">No current OVATION run from NOAA. The verdict returns as soon as one arrives; the outlook below still works.</p>
          </>
        ) : (
          <h1 id="verdict-heading">Reading the sky over {place.label}…</h1>
        )}
      </div>
      <div className="verdict-actions">
        <div style={{ marginBottom: 12 }}>
          <SightingButton place={place} dark={local ? local.sunElevation < -6 : false} call={call} onReported={onReported} />
        </div>
        <div className="place-line">
          <span className="chip">
            <Icon name="locate" size={14} /> {place.label} · {formatLat(place.lat)} {formatLon(place.lon)}
          </span>
          {local && <span className="chip">magnetic lat {local.geomagneticLat.toFixed(1)}°</span>}
          <button className="button ghost" type="button" onClick={onLocate}>
            Use my location
          </button>
          {!call && <ShareButton place={place} call={null} />}
        </div>
        <div style={{ marginTop: 14 }}>
          <AlertButton place={place} />
        </div>
        <WatchMode level={v?.level ?? null} headline={v?.headline ?? null} setRed={setRed} />
        {v && (
          <p className="provenance" style={{ marginTop: 10 }}>
            NOAA OVATION model for {formatUTC(v.forecastTime, now ?? undefined)} (solar wind measured{" "}
            {formatUTC(v.observationTime, now ?? undefined)}). {v.overheadProbability}% overhead, {v.horizonProbability}% within
            ~550 km poleward. Modeled, not a promise.
            {point?.status === "stale" && <strong style={{ color: "var(--warn)" }}> <Icon name="warn" size={14} /> The model run is out of date.</strong>}
          </p>
        )}
      </div>

      <div className="facts">
        <div className="fact">
          <span className="label">Kp needed here</span>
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
          <span className="label">Darkness</span>
          {local ? (
            local.darkNow ? (
              <>
                <span className="v">Dark now</span>
                <span className="m">
                  {local.nextDarkEnd ? `until ${fmtClock(local.nextDarkEnd, tz)} ${zn}` : "all night"} · Sun{" "}
                  {degNum(local.sunElevation)}°
                </span>
              </>
            ) : local.nextDarkStart ? (
              <>
                <span className="v">From {fmtClock(local.nextDarkStart, tz)}</span>
                <span className="m">
                  {zn} · until {local.nextDarkEnd ? fmtClock(local.nextDarkEnd, tz) : "—"} · Sun now {degNum(local.sunElevation)}°
                </span>
              </>
            ) : (
              <>
                <span className="v">No dark sky</span>
                <span className="m">The Sun stays above −12° in the next 36 h</span>
              </>
            )
          ) : (
            <span className="m">—</span>
          )}
        </div>

        <div className="fact">
          <span className="label">Moon</span>
          {local ? (
            <>
              <span className="v" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <MoonIcon illumination={local.moon.illumination} waxing={local.moon.waxing} />
                {Math.round(local.moon.illumination * 100)}%
              </span>
              <span className="m">
                {local.moonPhase} · {local.moon.altitude > 0 ? `up, ${local.moon.altitude.toFixed(0)}° high` : "below the horizon"}
                {local.moon.altitude > 0 && local.moon.illumination > 0.6 && " · washes out faint aurora"}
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
              {gridMeta?.status === "stale" && <span className="asof stale"><Icon name="warn" size={12} /> Model run out of date</span>}
            </>
          ) : (
            <span className="m">{cells ? "No cell reaches 10% anywhere right now" : "Loading the model…"}</span>
          )}
        </div>

        {cells && (
          <div className="fact" style={{ gridColumn: "1 / -1", borderRight: 0 }}>
            <LookCompass target={lookTarget(near10, place.lat, place.lon)} moon={local?.moon ?? null} />
          </div>
        )}

        <div className="fact" style={{ gridColumn: "1 / -1", borderRight: 0 }}>
          <span className="label">Weather now</span>
          {cloudNow ? (
            <>
              <span className="v">{cloudNow.total}%</span>
              <span className="m">
                low {cloudNow.low}% · mid {cloudNow.mid}% · high {cloudNow.high}%
                {cloudNow.tempC != null && ` · ${degC(cloudNow.tempC)}`}
                {cloudNow.feelsC != null && cloudNow.tempC != null && cloudNow.feelsC < cloudNow.tempC - 2 && ` (feels ${degC(cloudNow.feelsC)})`}
                {cloudNow.windKmh != null && ` · wind ${Math.round(cloudNow.windKmh)} km/h`}
                {cloudNow.precipProb != null && cloudNow.precipProb >= 20 && ` · ${cloudNow.precipProb}% rain/snow`} · Open-Meteo forecast
              </span>
            </>
          ) : (
            <span className="m">{outlook?.cloudsStatus === "unavailable" ? "Cloud forecast unavailable right now" : "Loading forecast…"}</span>
          )}
        </div>

        {v && local && (
          <details className="fact camera" style={{ gridColumn: "1 / -1", borderRight: 0 }}>
            <summary>
              <span className="label">Photograph it · starting settings for tonight</span>
            </summary>
            {(() => {
              const c = cameraAdvice(Math.max(v.overheadProbability, v.horizonProbability), local.moon.illumination, local.moon.altitude > 0, local.darkNow);
              return (
                <div className="kv" style={{ marginTop: 8 }}>
                  <span className="faint">Camera</span>
                  <span>
                    ISO {c.iso} · {c.seconds} s · {c.aperture}
                  </span>
                  <span className="faint">Phone</span>
                  <span>{c.phone}</span>
                  <span className="faint">Why</span>
                  <span className="muted">{c.note}</span>
                </div>
              );
            })()}
          </details>
        )}

        <div className="fact" style={{ gridColumn: "1 / -1", borderRight: 0 }}>
          <span className="label">Best chance in the next 3 nights</span>
          {outlook ? (
            best?.best ? (
              <>
                <span className="v">
                  {nightName(best.date, outlook.nights[0].date)}, {fmtClock(best.best.start, tz)}–{fmtClock(best.best.end, tz)} {zn}
                </span>
                <span className="m">
                  NOAA forecasts Kp {kpThirds(best.best.kp)} ({best.best.kind}) vs ≈ {kpThirds(outlook.kpNeeded)} needed here
                  {outlook.clouds?.bins[best.best.start] != null && ` · ${outlook.clouds.bins[best.best.start]}% cloud`}
                  {" · "}
                  <a href="#s-nights">see all nights</a>
                </span>
              </>
            ) : (
              <>
                <span className="v">No good window yet</span>
                <span className="m">
                  NOAA&apos;s highest forecast is Kp {kpThirds(Math.max(0, ...outlook.nights.map((n) => n.maxKp)))}; this place needs ≈{" "}
                  {outlook.reachable ? kpThirds(outlook.kpNeeded) : "more than 9"}. <a href="#s-nights">Night by night</a>
                </span>
              </>
            )
          ) : (
            <span className="m">Loading the 3-night outlook…</span>
          )}
        </div>
      </div>
    </div>
  );
}

function Welcome({
  onLocate,
  onPlace,
  geoMsg,
  data,
}: {
  onLocate: () => void;
  onPlace: (p: SelectedPlace) => void;
  geoMsg: string | null;
  data: Now;
}) {
  const kp = data.kpEstimate.latest?.kp;
  return (
    <div className="sky-card" aria-labelledby="verdict-heading">
      <div className="verdict-block" style={{ paddingBottom: 18 }}>
        <span className="label">Northern &amp; southern lights · live NOAA &amp; NASA data</span>
        <h1 id="verdict-heading" style={{ fontSize: "var(--step-4)" }}>
          Will you see the aurora tonight?
        </h1>
        <p className="reason" style={{ fontSize: "var(--step-1)" }}>
          SolarRadar reads the Sun, the solar wind and Earth&apos;s magnetic field in real time, then answers for your exact
          sky: whether aurora is likely, where to look, and the best hours in the next three nights — with darkness, moonlight
          and clouds taken into account.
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
          <p className="small" style={{ marginTop: 6 }}>{briefing(data, Date.now()).join(" ")}</p>
        </div>
        <p className="provenance" style={{ marginTop: 16 }}>
          Your location is rounded to ~100 km on your device before it is sent. No account, no tracking.
          {kp != null && ` Right now: estimated Kp ${kpThirds(kp)}.`}
        </p>
      </div>
    </div>
  );
}

