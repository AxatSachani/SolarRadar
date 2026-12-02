"use client";

import type { Now, RegionsResponse } from "@/lib/types";
import { fmtDuration, formatUTC, relativeTime } from "@/lib/format";
import { Sparkline, StatusChip } from "./ui";
import { Bullet, SCALES } from "./Bullet";
import { SolarWindStream } from "./SolarWindStream";
import { briefing } from "@/lib/briefing";
import { Icon } from "./Icon";

// From the Sun to your sky, in four measured steps. Each stage's sentence is
// derived from its numbers by fixed rules (no free text), so it can never
// claim more than the measurements show.

export function Chain({ data, regions, now }: { data: Now; regions: RegionsResponse | null; now: Date | null }) {
  const sw = data.solarWind;
  const d = data.drivers;
  const kp = data.kpEstimate.latest?.kp ?? null;
  const ovalEdge = kp != null ? 66.5 - 2 * kp : null;
  const maxM = regions?.items.reduce((m, r) => Math.max(m, r.mFlareProbability), 0) ?? null;
  const maxX = regions?.items.reduce((m, r) => Math.max(m, r.xFlareProbability), 0) ?? null;
  const flareCls = data.xray.class ?? "";
  const earthCME = data.cmes.earthDirected.find((c) => c.earthArrival && Date.parse(c.earthArrival) > (now?.getTime() ?? 0));

  const sunSay = !data.xray.class
    ? "X-ray data unavailable."
    : /^X/.test(flareCls)
      ? "A major X-class flare is in progress. Radio blackouts are likely on the dayside."
      : /^M/.test(flareCls)
        ? "An M-class flare is under way. Watch for a CME in the next hours."
        : earthCME
          ? "Quiet in X-rays now, but a CME launched earlier is heading for Earth."
          : maxM != null && maxM >= 30
            ? `Calm right now; NOAA gives up to ${maxM}% odds of an M-class flare today.`
            : "The Sun is calm in X-rays.";

  const southLong = d.southward.minutes >= 15;
  const windSay =
    sw.speed == null
      ? "Solar wind data unavailable."
      : southLong && sw.speed >= 500
        ? "Fast wind with the magnetic field pointing south: energy is pouring into Earth's field."
        : southLong
          ? `The field has pointed south for ${fmtDuration(d.southward.minutes)}, the key ingredient for aurora.`
          : sw.speed >= 600
            ? "Fast wind (a coronal hole stream or CME), but the field isn't pointing south yet."
            : (sw.bzGsm ?? 0) > 0
              ? "Slow-to-moderate wind with a northward field: the magnetosphere's door is mostly shut."
              : "Moderate wind; the field is wavering around zero.";

  const fieldSay =
    d.coupling == null
      ? "Coupling can't be computed without both plasma and field data."
      : d.coupling >= 15
        ? "Strong driving. Substorms and bright, dynamic aurora are likely."
        : d.coupling >= 6
          ? "Moderate driving: enough for active aurora at high latitudes."
          : "Weak driving: the field is quiet.";

  const hp = data.hemiPower.north;
  const auroraSay =
    hp == null
      ? "Auroral power unavailable."
      : hp >= 100
        ? "A major display: the oval is bright and far from the pole."
        : hp >= 40
          ? "An active oval. Visible well south of the Arctic in dark skies."
          : hp >= 15
            ? "A modest oval, mostly over the Arctic."
            : "A faint, compact oval close to the pole.";

  const arrivalIn = d.arrivesAt && now ? (Date.parse(d.arrivesAt) - now.getTime()) / 60_000 : null;

  return (
    <>
      {now && (
        <div className="brief" style={{ marginBottom: 16 }}>
          <span className="label">In one paragraph</span>
          <p style={{ marginTop: 6, maxWidth: "80ch" }}>{briefing(data, now.getTime()).join(" ")}</p>
        </div>
      )}
      <SolarWindStream
        speed={sw.speed}
        density={sw.density}
        bz={sw.bzGsm}
        by={d.byGsm}
        coupling={d.coupling}
        power={data.hemiPower.north}
        arrivalMinutes={d.arrivalMinutes}
        spacecraft={sw.spacecraft}
        stale={sw.plasma.status !== "fresh" || sw.mag.status !== "fresh"}
      />
      <p className="small faint" style={{ margin: "4px 0 0" }}>
        Light from flares takes 8 min 19 s · the solar wind 2–5 days · CMEs 15 h–4 days. L1 is 1.5 million km from Earth, 1% of the way to the Sun.
      </p>

      <div className="chain">
        <section className="stage" aria-labelledby="st-1">
          <div className="step">
            <span className="label">1 · Source</span>
            <StatusChip status={data.xray.status} />
          </div>
          <h3 id="st-1">The Sun</h3>
          <p className="say">{sunSay}</p>
          <dl>
            <dt>X-ray class now</dt>
            <dd>{data.xray.class ?? "—"}</dd>
            <dt>Latest flare</dt>
            <dd>{data.xray.latestFlare?.latestEvent?.maxClass ?? "—"}</dd>
            <dt>Active regions</dt>
            <dd>{regions ? regions.items.length : "—"}</dd>
            <dt>M / X flare odds</dt>
            <dd>{maxM != null ? `${maxM}% / ${maxX}%` : "—"}</dd>
            <dt>CMEs, last 7 days</dt>
            <dd>{data.cmes.status !== "down" ? data.cmes.count7d : "—"}</dd>
          </dl>
          <span className="asof">
            GOES-{data.xray.satellite} · {data.xray.time ? formatUTC(data.xray.time, now ?? undefined) : ""}
          </span>
        </section>

        <section className="stage" aria-labelledby="st-2">
          <div className="step">
            <span className="label">2 · In transit (L1)</span>
            <StatusChip status={sw.plasma.status === "fresh" && sw.mag.status === "fresh" ? "fresh" : sw.plasma.status === "down" ? "down" : "stale"} />
          </div>
          <h3 id="st-2">Solar wind</h3>
          <a className="learn-link" href="/learn/bz">
            What Bz means
          </a>
          <p className="say">{windSay}</p>
          {d.shock && (
            <p className="small" style={{ color: "var(--aurora-high)" }} role="note">
              <Icon name="zap" size={14} /> Possible shock at L1 {formatUTC(d.shock.time, now ?? undefined)}: speed {d.shock.speedBefore}→{d.shock.speedAfter}{" "}
              km/s, density ×{d.shock.densityRatio}, field ×{d.shock.btRatio}
              {now && Date.parse(d.shock.arrivesAt) > now.getTime() ? ` — reaches Earth ≈ ${formatUTC(d.shock.arrivesAt, now)}` : ""}. Automatic detection:
              often a CME arriving; watch Bz.
            </p>
          )}
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <ClockDial by={d.byGsm} bz={sw.bzGsm} />
            <span className="small faint" style={{ flex: 1 }}>
              Field direction (clock angle) — pointing down = south, the direction that lets energy in.
              {d.pressure != null && ` Pressure ${d.pressure.toFixed(1)} nPa.`}
            </span>
          </div>
          <div className="bullets">
            <Bullet label="Speed" value={sw.speed} {...SCALES.speed} />
            <Bullet label="Density" value={sw.density} {...SCALES.density} />
            <Bullet label="Bz (north–south)" value={sw.bzGsm} {...SCALES.bz} />
            <Bullet label="Bt (total field)" value={sw.bt} {...SCALES.bt} />
          </div>
          <p className="small">
            {d.arrivesAt && arrivalIn != null
              ? arrivalIn > 0
                ? `This parcel reaches Earth ≈ ${formatUTC(d.arrivesAt, now ?? undefined)} (in ${fmtDuration(arrivalIn)}).`
                : `This parcel reached Earth ≈ ${relativeTime(d.arrivesAt, now!)}.`
              : ""}
          </p>
          <span className="asof">
            {sw.spacecraft} · measured {sw.plasmaTime ? formatUTC(sw.plasmaTime, now ?? undefined) : "—"} · ETA ≈ 1.5 million km ÷ speed
          </span>
        </section>

        <section className="stage" aria-labelledby="st-3">
          <div className="step">
            <span className="label">3 · Coupling</span>
            <StatusChip status={data.kpEstimate.status} />
          </div>
          <h3 id="st-3">Earth&apos;s magnetic field</h3>
          <p className="say">{fieldSay}</p>
          <div>
            <span className="label">Energy coupling, last 3 h</span>
            <Sparkline
              values={(d.coupling3h ?? []).map((p) => p.coupling)}
              width={220}
              height={34}
              color="var(--series-3)"
              min={0}
              label="Newell coupling over the last three hours"
            />
          </div>
          <div className="bullets">
            <Bullet label="Energy coupling now" value={d.coupling} {...SCALES.coupling} />
            <Bullet label="Kp (1-min estimate)" value={kp} {...SCALES.kp} />
          </div>
          <dl>
            <dt>Bz south for</dt>
            <dd>{d.southward.minutes > 0 ? `${fmtDuration(d.southward.minutes)} (mean ${d.southward.meanBz} nT)` : "not south now"}</dd>
            <dt>Dst ring current</dt>
            <dd>{data.dst.latest ? `${Math.round(data.dst.latest.dst)} nT` : "—"}</dd>
          </dl>
          <span className="asof">Newell et al. 2007 coupling from measured v, By, Bz · Kyoto Dst</span>
        </section>

        <section className="stage" aria-labelledby="st-4">
          <div className="step">
            <span className="label">4 · Result</span>
            <StatusChip status={data.hemiPower.status} />
          </div>
          <h3 id="st-4">The aurora</h3>
          <p className="say">{auroraSay}</p>
          <div className="bullets">
            <Bullet label="Aurora power · north" value={hp} {...SCALES.power} />
            <Bullet label="Aurora power · south" value={data.hemiPower.south} {...SCALES.power} />
          </div>
          <dl>
            <dt>Oval edge (rule of thumb)</dt>
            <dd>{ovalEdge != null ? `≈ ${ovalEdge.toFixed(0)}° magnetic` : "—"}</dd>
            <dt>NOAA G-scale today</dt>
            <dd>{data.scales.days?.find((x) => x.offset === 0)?.g != null ? `G${data.scales.days.find((x) => x.offset === 0)!.g}` : "—"}</dd>
          </dl>
          <span className="asof">
            OVATION Prime power, valid {data.hemiPower.forecastTime ? formatUTC(data.hemiPower.forecastTime, now ?? undefined) : "—"}
          </span>
        </section>
      </div>
    </>
  );
}

/** IMF direction in the GSM y–z plane, as a compass: up = north, down = south. */
function ClockDial({ by, bz }: { by: number | null; bz: number | null }) {
  const size = 84;
  const c = size / 2;
  const r = 32;
  if (by == null || bz == null)
    return (
      <svg width={size} height={size} role="img" aria-label="IMF direction unavailable">
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line-2)" />
      </svg>
    );
  const mag = Math.hypot(by, bz) || 1;
  const len = Math.min(r - 4, 8 + (mag / 20) * (r - 12));
  const x = c + (by / mag) * len;
  const y = c - (bz / mag) * len;
  const south = bz < 0;
  return (
    <svg width={size} height={size} role="img" aria-label={`Magnetic field points ${south ? "south" : "north"}${by > 0 ? " and duskward" : " and dawnward"}`}>
      <path d={`M${c - r} ${c} A${r} ${r} 0 0 0 ${c + r} ${c} Z`} fill={south ? "color-mix(in srgb, var(--aurora) 14%, transparent)" : "transparent"} />
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line-2)" />
      <line x1={c - r} x2={c + r} y1={c} y2={c} stroke="var(--line)" />
      <text x={c} y={9} textAnchor="middle" style={{ fontSize: 9, fill: "var(--text-3)", fontFamily: "var(--mono)" }}>
        N
      </text>
      <text x={c} y={size - 1} textAnchor="middle" style={{ fontSize: 9, fill: "var(--text-3)", fontFamily: "var(--mono)" }}>
        S
      </text>
      <line x1={c} y1={c} x2={x} y2={y} stroke={south ? "var(--aurora)" : "var(--text-2)"} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx={x} cy={y} r="3" fill={south ? "var(--aurora)" : "var(--text-2)"} />
    </svg>
  );
}
