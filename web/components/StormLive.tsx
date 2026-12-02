"use client";

import { useMemo } from "react";
import type { KpPoint, Now, SightingCell, StormRankResponse } from "@/lib/types";
import { formatLat, formatLon, formatUTC, kpThirds } from "@/lib/format";
import { useResource } from "@/lib/useResource";
import { arrivalClock, bzRead, darkReach, dstClass, gFromKp, ownRecord, perYear, rankTarget, type StormState } from "@/lib/storm";
import { GREAT_STORMS } from "@/lib/greatStorms";
import { ShareSheet } from "./ShareSheet";

// Storm Live (CLAUDE.md §7 "storm mode"): shown at the top of Tonight while a
// storm is measured (Kp estimate ≥ 5) or one is coming (Earth-directed CME
// within 72 h, or a NOAA G forecast). Every number is a live reading with its
// time; when an input is missing the cell says so instead of guessing.

type Verif = { tracking: boolean; bins: { start: string; observed: number | null }[] };

const KIND: Record<string, string> = { observed: "observed", estimated: "NOAA estimate", predicted: "NOAA forecast" };

export function StormLive({
  state,
  data,
  now,
  kpPoints,
  cells,
  gridTime,
  south,
  sightings,
}: {
  state: StormState;
  data: Now;
  now: Date;
  kpPoints: KpPoint[] | null;
  cells: Uint8Array | null;
  gridTime: string | null;
  south: boolean;
  sightings: SightingCell[] | null;
}) {
  const t = now.getTime();
  const verif = useResource<Verif>("/v1/kp/verification?days=60", { every: 30 * 60_000 });
  const sw = data.solarWind;
  const bz = bzRead(sw.mag.status === "down" ? null : sw.bzGsm);
  const reach = useMemo(() => (cells ? darkReach(cells, south ? "south" : "north", gridTime ? new Date(gridTime) : now) : null), [cells, south, gridTime, now]);
  const reports = (sightings ?? []).reduce((a, c) => a + c.count, 0);
  const record = verif.data?.tracking ? ownRecord(verif.data.bins, state.kp) : null;
  // "Strongest since …" against GFZ Potsdam's Kp record since 1932 (D-045).
  const target = rankTarget(state);
  const rank = useResource<StormRankResponse>(target ? `/v1/storm/rank${target.kp != null ? `?kp=${target.kp}` : ""}` : null, { every: 10 * 60_000 });
  const rk =
    rank.data && rank.data.status !== "down" && rank.data.from && rank.data.to && rank.data.kp != null
      ? { ...rank.data, from: rank.data.from, to: rank.data.to, kp: rank.data.kp }
      : null;

  // Kp: last 24 h and next 24 h of 3-hour bins (observed / estimate / forecast).
  const bins = useMemo(() => {
    if (!kpPoints) return [];
    return kpPoints.filter((p) => p.binMinutes >= 180 && Date.parse(p.time) > t - 24 * 3600_000 && Date.parse(p.time) < t + 24 * 3600_000).slice(-16);
  }, [kpPoints, t]);

  const head = state.preview
    ? "Preview · no storm right now (all values are live)"
    : state.mode === "storm"
      ? `G${state.gNow} storm in progress`
      : state.cme
        ? arrivalClock(state.cme.earthArrival!, t).past
          ? "CME arrival window open"
          : "CME heading for Earth"
        : `NOAA storm watch: G${state.watch!.g}`;

  const dstNow = data.dst.status !== "down" ? (data.dst.latest?.dst ?? null) : null;
  const dstMin = data.dst.status !== "down" ? (data.dst.min24h?.dst ?? dstNow) : null;
  const scale = Math.max(...GREAT_STORMS.map((s) => -s.dst));
  const shareText =
    state.mode === "storm"
      ? `G${state.gNow} geomagnetic storm in progress${reach ? `: aurora modeled as far as ${formatLat(reach.lat)} where it's dark` : ""}. Live list:`
      : state.cme
        ? `A CME is modeled to reach Earth ${formatUTC(state.cme.earthArrival!)} (±10 h). Where aurora is possible right now:`
        : "NOAA is forecasting geomagnetic storm conditions. Where aurora is possible right now:";

  return (
    <section className={`storm-live mode-${state.mode}`} aria-labelledby="storm-live-h">
      <div className="storm-head">
        <span className="storm-tag">
          <span className="blip" aria-hidden="true" /> Storm live
        </span>
        <h2 id="storm-live-h">{head}</h2>
        <ShareSheet kind="now" path="/now" name="storm-now" text={shareText} defaultFormat="story" className="button primary" label="Share storm" />
      </div>

      <div className="storm-grid">
        <div className="storm-cell cell-arrival">
          <span className="label">{state.cme ? "CME arrival · NASA WSA-Enlil" : "NOAA forecast"}</span>
          {state.cme ? (
            <Arrival cme={state.cme} t={t} now={now} />
          ) : state.watch ? (
            <>
              <strong className="big">G{state.watch.g}</strong>
              <span className="m">
                {state.watch.text ?? "storm"} conditions forecast {new Date(state.watch.time).toUTCString().slice(0, 11)} · NOAA SWPC 3-day forecast
              </span>
            </>
          ) : (
            <span className="m">No storm-level CME arrival is modeled in the next 72 h (NASA WSA-Enlil), and NOAA forecasts no G storm.</span>
          )}
        </div>

        <div className={`storm-cell cell-bz ${bz ? `t-${bz.tone}` : ""}`}>
          <span className="label">Bz · the on-switch</span>
          {bz && sw.bzGsm != null ? (
            <>
              <strong className="big">
                {sw.bzGsm > 0 ? "+" : ""}
                {sw.bzGsm.toFixed(1)} <small>nT</small>
              </strong>
              <BzBar bz={sw.bzGsm} />
              <span className="m">
                {bz.word} · {sw.spacecraft ?? "L1"} · {sw.magTime ? formatUTC(sw.magTime, now) : ""}
              </span>
            </>
          ) : (
            <span className="m">Magnetic field data unavailable right now.</span>
          )}
        </div>

        <div className="storm-cell cell-wind">
          <span className="label">Solar wind at L1</span>
          {sw.plasma.status !== "down" && sw.speed != null ? (
            <>
              <strong className="big">
                {Math.round(sw.speed)} <small>km/s</small>
              </strong>
              <span className="m">
                {sw.density != null ? `${sw.density.toFixed(1)} p/cm³ · ` : ""}
                {sw.speed >= 600 ? "fast" : sw.speed >= 450 ? "elevated" : "slow"} · {sw.plasmaTime ? formatUTC(sw.plasmaTime, now) : ""}
              </span>
              <span className="m faint">Reaches Earth in about {Math.round(1.5e6 / sw.speed / 60)} min</span>
            </>
          ) : (
            <span className="m">Solar wind data unavailable right now.</span>
          )}
        </div>

        <div className="storm-cell cell-kp">
          <span className="label">Kp · last and next 24 h</span>
          {state.kp != null ? (
            <strong className="big">
              {kpThirds(state.kp)} <small>{gFromKp(state.kp) ? `G${gFromKp(state.kp)}` : "below storm level"}</small>
            </strong>
          ) : (
            <strong className="big">—</strong>
          )}
          {bins.length > 0 ? (
            <ol className="kp-mini" aria-label="Kp in 3-hour bins">
              {bins.map((b) => {
                const at = Date.parse(b.time);
                const cur = at <= t && t < at + b.binMinutes * 60_000;
                return (
                  <li
                    key={b.time}
                    className={`k-${b.kind} ${b.kp >= 5 ? "storm" : b.kp >= 4 ? "active" : ""} ${cur ? "cur" : ""}`}
                    title={`${formatUTC(b.time, now)}: Kp ${kpThirds(b.kp)} (${KIND[b.kind] ?? b.kind})`}
                  >
                    <span style={{ height: `${Math.max(4, (b.kp / 9) * 100)}%` }} />
                    <span className="visually-hidden">{`${formatUTC(b.time, now)}: Kp ${kpThirds(b.kp)}, ${KIND[b.kind] ?? b.kind}`}</span>
                  </li>
                );
              })}
            </ol>
          ) : null}
          <span className="m">
            {state.kpTime ? `NOAA 1-min estimate · ${formatUTC(state.kpTime, now)} · hollow bars = forecast` : "Kp estimate unavailable"}
          </span>
        </div>

        <div className="storm-cell cell-reach">
          <span className="label">How far from the pole</span>
          {reach ? (
            <>
              <strong className="big">{formatLat(reach.lat)}</strong>
              <span className="m">
                furthest dark place with at least a low chance, near {formatLon(reach.lon)} · OVATION {gridTime ? formatUTC(gridTime, now) : ""}
              </span>
              <a className="small" href="#map">
                See it on the live map →
              </a>
            </>
          ) : (
            <span className="m">{cells ? "Nowhere dark reaches a low chance right now." : "Aurora model loading or unavailable."}</span>
          )}
        </div>

        <div className="storm-cell cell-reports">
          <span className="label">Visitor reports · last 3 h</span>
          <strong className="big">{sightings ? reports : "—"}</strong>
          <span className="m">{sightings ? "people tapping “I see aurora” · unverified" : "reports unavailable"}</span>
          <a className="small" href="/now">
            Where it&apos;s visible now →
          </a>
        </div>
      </div>

      <div className="storm-size" aria-labelledby="storm-size-h">
        <div className="storm-size-head">
          <h3 id="storm-size-h">How big is this storm?</h3>
          <a className="small" href="/learn/great-storms">
            The great storms →
          </a>
        </div>
        {dstMin != null ? (
          <>
            <p className="small" style={{ margin: "0 0 10px" }}>
              Dst {dstNow != null ? `${Math.round(dstNow)} nT now` : ""}
              {data.dst.min24h ? `, lowest ${Math.round(dstMin)} nT in 24 h` : ""} ({dstClass(dstMin)}) · Kyoto quick-look ·{" "}
              {data.dst.latest ? formatUTC(data.dst.latest.time, now) : ""}. More negative = bigger storm.
            </p>
            <ul className="size-bars">
              <li className="today">
                <span className="n">Now (24 h low)</span>
                <span className="track">
                  <span style={{ width: `${Math.max(0.6, Math.min(100, (-Math.min(0, dstMin) / scale) * 100))}%` }} />
                </span>
                <span className="v">{Math.round(dstMin)} nT</span>
              </li>
              {GREAT_STORMS.map((s) => (
                <li key={s.name}>
                  <span className="n">
                    {s.name} <span className="faint">{s.date.slice(-4)}</span>
                  </span>
                  <span className="track">
                    <span style={{ width: `${(-s.dst / scale) * 100}%` }} />
                  </span>
                  <span className="v">{s.dst} nT</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="small muted">Dst (the storm-size index) is unavailable right now.</p>
        )}
        {rk && target && (
          <p className="storm-rank" style={{ margin: "12px 0 0" }}>
            <strong>
              {target.source === "measured"
                ? `Kp ${kpThirds(rk.kp)} now`
                : target.source === "enlil"
                  ? `If NASA Enlil's Kp ${kpThirds(rk.kp)} estimate comes true`
                  : `If NOAA's G${rk.kp - 4} forecast (Kp ${kpThirds(rk.kp)}) comes true`}
              {rk.lastReached
                ? `: ${target.source === "measured" ? "the strongest" : "it would be the strongest"} since ${new Date(`${rk.lastReached.date}T12:00:00Z`).toUTCString().slice(5, 16)}`
                : `: not reached in the record since ${rk.from.slice(0, 4)}`}
            </strong>
            <span className="small muted">
              {rk.lastReached
                ? ` — the last UT day Kp reached ${kpThirds(rk.kp)} (peak ${kpThirds(rk.lastReached.maxKp)}${rk.lastReached.definitive ? "" : ", provisional"}), not counting ${target.source === "measured" ? "this storm's" : "the"} last 3 days. `
                : " "}
              Days at that level since {rk.from.slice(0, 4)}: {rk.daysReached.toLocaleString("en")} ({perYear(rk.daysReached, rk.from, rk.to)}).
              {target.source === "measured" && rk.kpTime ? ` Kp: ${rk.kpSource}, ${formatUTC(rk.kpTime, now)}.` : ""}
            </span>
            <span className="small faint"> {rk.attribution}.</span>
          </p>
        )}
        {record && !rk && (
          <p className="small" style={{ margin: "10px 0 0" }}>
            {record.beats && state.kp != null
              ? `Kp ${kpThirds(state.kp)} now is the highest in SolarRadar's own record, which starts ${formatUTC(record.since, now)}.`
              : record.max
                ? `Highest Kp in SolarRadar's own record (since ${formatUTC(record.since, now)}): ${kpThirds(record.max.kp)}, ${formatUTC(record.max.start, now)}.`
                : null}{" "}
            <span className="faint">Historic values are published Dst minima; older ones are uncertain.</span>
          </p>
        )}
      </div>
    </section>
  );
}

function Arrival({ cme, t, now }: { cme: NonNullable<StormState["cme"]>; t: number; now: Date }) {
  const c = arrivalClock(cme.earthArrival!, t);
  return (
    <>
      <strong className="big">{c.past ? (c.inWindow ? "Window open" : "Arrived?") : `T−${c.text}`}</strong>
      <span className="m">
        Modeled arrival {formatUTC(cme.earthArrival!, now)}
        {cme.earthGlancing ? " (glancing blow)" : ""}; likely between {formatUTC(c.from, now)} and {formatUTC(c.to, now)}.
      </span>
      {cme.kpRange && cme.kpRange.length >= 2 && (
        <span className="m">
          Enlil Kp estimate {cme.kpRange[0]}–{cme.kpRange[cme.kpRange.length - 1]}
        </span>
      )}
      <span className="m faint">Arrival is the start; Bz decides how strong it gets.</span>
    </>
  );
}

function BzBar({ bz }: { bz: number }) {
  const lim = 20;
  const v = Math.max(-lim, Math.min(lim, bz));
  const pos = ((v + lim) / (2 * lim)) * 100;
  return (
    <div className="bz-bar" role="img" aria-label={`Bz ${bz.toFixed(1)} nT on a scale from −20 (south) to +20 (north)`}>
      <span className="zero" />
      <span className="mark" style={{ left: `${pos}%` }} />
      <span className="lbl l">south −20</span>
      <span className="lbl r">+20 north</span>
    </div>
  );
}
