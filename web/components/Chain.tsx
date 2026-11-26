"use client";

import type { Now, RegionsResponse } from "@/lib/types";
import { fmtDuration, formatUTC, kpThirds, relativeTime } from "@/lib/format";
import { Sparkline, StatusChip } from "./ui";
import { briefing } from "@/lib/briefing";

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
      <svg viewBox="0 0 900 132" className="schematic" role="img" aria-label="Schematic of the Sun, the L1 monitoring point, and Earth, with travel times">
        <defs>
          <radialGradient id="sunGrad">
            <stop offset="0" stopColor="#fff3c4" />
            <stop offset="0.6" stopColor="#ffb347" />
            <stop offset="1" stopColor="#ff7a1a" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="60" cy="66" r="54" fill="url(#sunGrad)" />
        <line x1="120" y1="66" x2="826" y2="66" stroke="var(--line-2)" strokeDasharray="3 5" />
        {/* L1 sits 1% of the way from Earth: shown closer than to scale. */}
        <line x1="760" y1="40" x2="760" y2="92" stroke="var(--accent)" />
        <text x="760" y="32" textAnchor="middle" style={{ fill: "var(--accent)" }}>
          L1 · {sw.spacecraft ?? "monitor"}
        </text>
        <circle cx="850" cy="66" r="14" fill="#2b5fa0" />
        <circle cx="850" cy="66" r="22" fill="none" stroke="var(--aurora)" strokeOpacity="0.5" />
        <text x="850" y="112" textAnchor="middle">Earth</text>
        <text x="60" y="128" textAnchor="middle">Sun</text>
        <text x="440" y="56" textAnchor="middle">light (flares): 8 min 19 s · solar wind: 2–5 days · CMEs: 15 h–4 days</text>
        <text x="796" y="84" textAnchor="middle" style={{ fill: "var(--text-2)", fontSize: 10 }}>
          {d.arrivalMinutes != null ? `≈${Math.round(d.arrivalMinutes)} min` : "—"}
        </text>
        <text x="440" y="86" textAnchor="middle" style={{ fill: "var(--text-3)", fontSize: 10 }}>
          150 million km · L1 drawn closer than to scale (1.5 million km from Earth)
        </text>
      </svg>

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
          <span className="asof">GOES-{data.xray.satellite} · {data.xray.time ? formatUTC(data.xray.time, now ?? undefined) : ""}</span>
        </section>

        <section className="stage" aria-labelledby="st-2">
          <div className="step">
            <span className="label">2 · In transit (L1)</span>
            <StatusChip status={sw.plasma.status === "fresh" && sw.mag.status === "fresh" ? "fresh" : sw.plasma.status === "down" ? "down" : "stale"} />
          </div>
          <h3 id="st-2">Solar wind</h3>
          <p className="say">{windSay}</p>
          {d.shock && (
            <p className="small" style={{ color: "var(--aurora-high)" }} role="note">
              ⚡ Possible shock at L1 {formatUTC(d.shock.time, now ?? undefined)}: speed {d.shock.speedBefore}→{d.shock.speedAfter} km/s, density
              ×{d.shock.densityRatio}, field ×{d.shock.btRatio}
              {now && Date.parse(d.shock.arrivesAt) > now.getTime() ? ` — reaches Earth ≈ ${formatUTC(d.shock.arrivesAt, now)}` : ""}. Automatic
              detection: often a CME arriving; watch Bz.
            </p>
          )}
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <ClockDial by={d.byGsm} bz={sw.bzGsm} />
            <dl style={{ flex: 1 }}>
              <dt>Speed</dt>
              <dd>{sw.speed != null ? `${Math.round(sw.speed)} km/s` : "—"}</dd>
              <dt>Density</dt>
              <dd>{sw.density != null ? `${sw.density.toFixed(1)} /cm³` : "—"}</dd>
              <dt>Pressure</dt>
              <dd>{d.pressure != null ? `${d.pressure.toFixed(1)} nPa` : "—"}</dd>
              <dt>Bz · Bt</dt>
              <dd>
                {sw.bzGsm != null ? `${sw.bzGsm.toFixed(1)}` : "—"} · {sw.bt != null ? `${sw.bt.toFixed(1)} nT` : "—"}
              </dd>
            </dl>
          </div>
          <p className="small">
            {d.arrivesAt && arrivalIn != null
              ? arrivalIn > 0
                ? `This parcel reaches Earth ≈ ${formatUTC(d.arrivesAt, now ?? undefined)} (in ${fmtDuration(arrivalIn)}).`
                : `This parcel reached Earth ≈ ${relativeTime(d.arrivesAt, now!)}.`
              : ""}
          </p>
          <span className="asof">{sw.spacecraft} · measured {sw.plasmaTime ? formatUTC(sw.plasmaTime, now ?? undefined) : "—"} · ETA ≈ 1.5 million km ÷ speed</span>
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
          <dl>
            <dt>Coupling now</dt>
            <dd>{d.coupling != null ? `${d.coupling.toFixed(1)} kNewell` : "—"}</dd>
            <dt>Bz south for</dt>
            <dd>{d.southward.minutes > 0 ? `${fmtDuration(d.southward.minutes)} (mean ${d.southward.meanBz} nT)` : "not south now"}</dd>
            <dt>Kp (1-min estimate)</dt>
            <dd>{kp != null ? kpThirds(kp) : "—"}</dd>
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
          <dl>
            <dt>Auroral power · north</dt>
            <dd>{hp != null ? `${Math.round(hp)} GW` : "—"}</dd>
            <dt>Auroral power · south</dt>
            <dd>{data.hemiPower.south != null ? `${Math.round(data.hemiPower.south)} GW` : "—"}</dd>
            <dt>Oval edge (rule of thumb)</dt>
            <dd>{ovalEdge != null ? `≈ ${ovalEdge.toFixed(0)}° magnetic` : "—"}</dd>
            <dt>NOAA G-scale today</dt>
            <dd>{data.scales.days?.find((x) => x.offset === 0)?.g != null ? `G${data.scales.days.find((x) => x.offset === 0)!.g}` : "—"}</dd>
          </dl>
          <span className="asof">OVATION Prime power, valid {data.hemiPower.forecastTime ? formatUTC(data.hemiPower.forecastTime, now ?? undefined) : "—"}</span>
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
      <text x={c} y={9} textAnchor="middle" style={{ fontSize: 9, fill: "var(--text-3)", fontFamily: "var(--mono)" }}>N</text>
      <text x={c} y={size - 1} textAnchor="middle" style={{ fontSize: 9, fill: "var(--text-3)", fontFamily: "var(--mono)" }}>S</text>
      <line x1={c} y1={c} x2={x} y2={y} stroke={south ? "var(--aurora)" : "var(--text-2)"} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx={x} cy={y} r="3" fill={south ? "var(--aurora)" : "var(--text-2)"} />
    </svg>
  );
}
