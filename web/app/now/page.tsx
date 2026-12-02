import type { Metadata } from "next";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SiteHeader } from "@/components/SiteHeader";
import { ShareSheet } from "@/components/ShareSheet";
import { nowCard, type NowCardData } from "@/lib/cardData";
import { getNow, getSightings } from "@/lib/api";
import { INTENSITY } from "@/lib/sightings";
import { distanceBearing } from "@/lib/sky";
import { CITIES } from "@/lib/cities";
import { formatUTC, kpThirds } from "@/lib/format";
import { decodeGrid, CELLS } from "@/lib/auroraMap";
import { ovalEdges, edgesPath, landPathFromRings, polarXY, EDGE_LAT } from "@/lib/nowMap";
import type { SightingCell } from "@/lib/types";

// "Where is the aurora right now?" — every place on our list with a chance
// AND a dark sky, from the live OVATION run (same rules as the dashboard).
// Static, revalidated every 2 minutes: the page people pass around in a storm.
export const revalidate = 120;

export const metadata: Metadata = {
  title: "Where is the aurora right now? Live list",
  description: "Live list and map of places where the northern or southern lights are possible right now, from NOAA's aurora model, updated every few minutes.",
  openGraph: { images: [{ url: "/card/now?f=og", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", images: ["/card/now?f=og"] },
};

const GROUPS = [
  { level: "likely", title: "Likely overhead", note: "Strong enough to see with the naked eye once it's dark." },
  { level: "possible", title: "Possible", note: "Look low toward the pole; a phone camera shows more than your eyes." },
  { level: "low", title: "Low chance · camera", note: "Faint: long exposures may catch it near the horizon." },
] as const;
const SHOW = 12;
const R = 210;

let landCache: Promise<string> | null = null;
function land(): Promise<string> {
  landCache ??= readFile(join(process.cwd(), "public/geo/land-110m.v1.json"), "utf8")
    .then((t) => landPathFromRings((JSON.parse(t) as { rings: number[][] }).rings, R))
    .catch(() => "");
  return landCache;
}

type Spot = NowCardData["spots"][number];

export default async function NowPage() {
  const [d, sres, nres, landD] = await Promise.all([nowCard(CITIES.length), getSightings(), getNow(), land()]);
  const reports = sres.ok && sres.data.enabled ? sres.data.cells : null;
  const now = nres.ok ? nres.data : null;
  // eslint-disable-next-line react-hooks/purity -- server render time
  const renderMs = Date.now();

  // Friendly name: nearest listed place within 150 km, else coordinates.
  const nameOf = (lat: number, lon: number) => {
    let best: { n: string; km: number } | null = null;
    for (const c of CITIES) {
      const km = distanceBearing(lat, lon, c.lat, c.lon).km;
      if (km < 150 && (!best || km < best.km)) best = { n: c.name, km };
    }
    return best ? `near ${best.n}` : `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`;
  };

  const spots = d?.spots ?? [];
  const north = spots.filter((s) => s.lat >= 0).length;
  const likely = spots.filter((s) => s.level === "likely").length;
  const kp = now?.kpEstimate.latest ?? null;
  const hp = now?.hemiPower ?? null;

  let oval: { faint: string; main: string } | null = null;
  if (d?.grid?.data) {
    try {
      const cells = decodeGrid(d.grid.data);
      if (cells.length === CELLS) oval = { faint: edgesPath(R, ovalEdges(cells, 5)), main: edgesPath(R, ovalEdges(cells, 10)) };
    } catch {
      oval = null;
    }
  }

  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap now-page" style={{ paddingBottom: 40 }}>
        <section className="now-hero">
          <div className="label">Live · NOAA OVATION</div>
          <h1>Where is the aurora right now?</h1>
          {!d ? (
            <p className="unavailable">NOAA&apos;s aurora model is unavailable right now, so we can&apos;t list places. This page updates every 2 minutes.</p>
          ) : (
            <>
              <p className="lede">
                {d.total > 0
                  ? `${d.total} of our ${CITIES.length} places have a chance of aurora and a dark sky right now.`
                  : "None of our places has both a chance of aurora and a dark sky right now."}{" "}
                Model run for {formatUTC(d.asOf)}; this page refreshes every 2 minutes. Modeled, not a promise.
              </p>
              <div className="place-line" style={{ margin: "14px 0 0" }}>
                <ShareSheet
                  kind="now"
                  path="/now"
                  name="aurora-now"
                  text={
                    d.total
                      ? `Aurora possible right now in ${spots
                          .slice(0, 3)
                          .map((s) => s.name)
                          .join(", ")} (NOAA model). Live list:`
                      : "Where is the aurora right now? Live list from NOAA's model:"
                  }
                  defaultFormat="square"
                  className="button primary"
                />
                <a className="button" href="/">
                  Check my own sky →
                </a>
              </div>
            </>
          )}
        </section>

        <ul className="now-stats" aria-label="Right now">
          <li className="panel">
            <span className="label">Places with a chance</span>
            <strong>{d ? d.total : "—"}</strong>
            <span className="m">{d ? `${north} north · ${d.total - north} south` : "model unavailable"}</span>
          </li>
          <li className="panel">
            <span className="label">Likely overhead</span>
            <strong className={likely ? "lvl-likely" : undefined}>{d ? likely : "—"}</strong>
            <span className="m">{d ? `places · OVATION ${formatUTC(d.asOf)}` : "model unavailable"}</span>
          </li>
          <li className="panel">
            <span className="label">Aurora power</span>
            {hp && hp.status !== "down" && hp.north != null ? (
              <>
                <strong>
                  {Math.round(hp.north)} <small>GW north</small>
                </strong>
                <span className="m">
                  {hp.south != null ? `${Math.round(hp.south)} GW south · ` : ""}
                  {hp.forecastTime ? formatUTC(hp.forecastTime) : ""}
                </span>
              </>
            ) : (
              <>
                <strong>—</strong>
                <span className="m">unavailable right now</span>
              </>
            )}
          </li>
          <li className="panel">
            <span className="label">Kp now (estimate)</span>
            {kp ? (
              <>
                <strong className={kp.kp >= 5 ? "lvl-low" : undefined}>{kpThirds(kp.kp)}</strong>
                <span className="m">
                  {kp.kp >= 5 ? `G${Math.min(5, Math.floor(kp.kp) - 4)} storm · ` : ""}NOAA · {formatUTC(kp.time)}
                </span>
              </>
            ) : (
              <>
                <strong>—</strong>
                <span className="m">unavailable right now</span>
              </>
            )}
          </li>
        </ul>

        <div className="now-grid">
          <section className="panel now-places" aria-labelledby="now-places-h">
            <div className="panel-head">
              <h2 id="now-places-h">Places with a chance now</h2>
              <a className="small" href="/aurora">
                All city pages →
              </a>
            </div>
            {!d ? (
              <p className="small muted">The list returns as soon as NOAA publishes a model run.</p>
            ) : d.total === 0 ? (
              <p className="small muted">
                Nowhere on our list right now: either the oval is quiet or it&apos;s daylight under it. Check back after dark, or set an alert on{" "}
                <a href="/">your own sky</a>.
              </p>
            ) : (
              GROUPS.map((g) => {
                const rows = spots.filter((s) => s.level === g.level);
                if (!rows.length) return null;
                return (
                  <div key={g.level} className="now-group">
                    <h3 className={`lvl-${g.level}`}>
                      <span className="dot" aria-hidden="true" /> {g.title} <span className="count">{rows.length}</span>
                    </h3>
                    <p className="small faint">{g.note}</p>
                    <SpotList rows={rows.slice(0, SHOW)} />
                    {rows.length > SHOW && (
                      <details className="now-more">
                        <summary>Show {rows.length - SHOW} more</summary>
                        <SpotList rows={rows.slice(SHOW)} />
                      </details>
                    )}
                  </div>
                );
              })
            )}
          </section>

          <div className="now-side">
            <figure className="panel now-map">
              <div className="panel-head">
                <h2>Northern oval now</h2>
                {d && <span className="chip">OVATION · {formatUTC(d.asOf)}</span>}
              </div>
              <NowMap land={landD} oval={oval} spots={spots} reports={reports} />
              <figcaption className="now-legend">
                <span>
                  <i className="sw faint" aria-hidden="true" /> 5–9% chance
                </span>
                <span>
                  <i className="sw main" aria-hidden="true" /> 10%+ chance
                </span>
                <span>
                  <i className="sw spot" aria-hidden="true" /> place on the list
                </span>
                <span>
                  <i className="sw report" aria-hidden="true" /> visitor report
                </span>
                <span className="faint">North pole at the centre, edge at {EDGE_LAT}°N, 0° longitude at the bottom.</span>
              </figcaption>
            </figure>

            <section className="panel now-reports" aria-labelledby="now-rep-h">
              <div className="panel-head">
                <h2 id="now-rep-h">Visitor reports, last 3 h</h2>
                <span className="chip">unverified</span>
              </div>
              <p className="small muted" style={{ marginTop: 0 }}>
                People tapping &quot;I see aurora&quot; on SolarRadar. Never used in any forecast; ~100 km areas.
              </p>
              {!reports ? (
                <p className="unavailable">Visitor reports are unavailable right now.</p>
              ) : reports.length === 0 ? (
                <p className="small faint">No reports in the last 3 hours.</p>
              ) : (
                <ol className="now-list">
                  {reports.slice(0, 12).map((c) => (
                    <li key={`${c.lat},${c.lon}`} className={`lvl-row ${c.strongest === "camera" ? "lvl-low" : "lvl-possible"}`}>
                      <span className="dot" aria-hidden="true" />
                      <span>
                        <strong>
                          {c.count} report{c.count === 1 ? "" : "s"}
                        </strong>{" "}
                        <span className="muted">{nameOf(c.lat, c.lon)}</span>
                      </span>
                      <span className="small">
                        {INTENSITY[c.strongest].label.toLowerCase()} · {Math.max(0, Math.round((renderMs - Date.parse(c.latest)) / 60_000))} min ago
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>

        <section className="panel now-how" aria-labelledby="now-how-h">
          <h2 id="now-how-h">How to use this</h2>
          <ol className="now-steps">
            <li>
              <strong>Find a place near you</strong>
              <span>Each name opens its city page: tonight&apos;s odds, darkness and clouds for that town.</span>
            </li>
            <li>
              <strong>Check your exact sky</strong>
              <span>
                <a href="/">The live dashboard</a> answers for your location, with the best hour and where to look.
              </span>
            </li>
            <li>
              <strong>Get an alert</strong>
              <span>Set one on the dashboard and we notify you when aurora may be visible where you are.</span>
            </li>
          </ol>
          <p className="small faint" style={{ margin: "12px 0 0" }}>
            A place is listed when NOAA&apos;s OVATION model gives it a chance and the Sun is low enough for a dark sky. Clouds aren&apos;t included here; the
            dashboard and city pages add them.
          </p>
        </section>
      </main>
    </div>
  );
}

function SpotList({ rows }: { rows: Spot[] }) {
  return (
    <ol className="now-list">
      {rows.map((s) => (
        <li key={s.name} className={`lvl-row lvl-${s.level}`}>
          <span className="dot" aria-hidden="true" />
          <a href={`/aurora/${s.slug}`}>
            <strong>{s.name}</strong> <span className="muted">{s.region}</span>
          </a>
          <span className="now-pct">
            <span className="bar" aria-hidden="true">
              <span style={{ width: `${Math.max(3, Math.min(100, s.overhead * 2))}%` }} />
            </span>
            <span className="small">{s.overhead}% overhead</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function NowMap({ land, oval, spots, reports }: { land: string; oval: { faint: string; main: string } | null; spots: Spot[]; reports: SightingCell[] | null }) {
  const at = (lat: number, lon: number) => polarXY(R, lat, lon);
  const north = spots.filter((s) => s.lat > EDGE_LAT);
  const rep = (reports ?? []).filter((c) => c.lat > EDGE_LAT);
  const label = oval
    ? `Map of the northern auroral oval from NOAA OVATION with ${north.length} listed places marked${rep.length ? ` and ${rep.length} visitor report areas` : ""}.`
    : "Aurora model unavailable; map shows coastlines only.";
  return (
    <svg className="now-svg" viewBox={`-6 -6 ${R * 2 + 12} ${R * 2 + 12}`} role="img" aria-label={label}>
      <defs>
        <clipPath id="now-disk">
          <circle cx={R} cy={R} r={R} />
        </clipPath>
      </defs>
      <circle cx={R} cy={R} r={R} className="disk" />
      <g clipPath="url(#now-disk)">
        {land && <path d={land} className="land" />}
        {[50, 60, 70, 80].map((a) => (
          <circle key={a} cx={R} cy={R} r={((90 - a) / (90 - EDGE_LAT)) * R} className="ring" />
        ))}
        {oval && <path d={oval.faint} className="oval faint" />}
        {oval && <path d={oval.main} className="oval main" />}
      </g>
      <circle cx={R} cy={R} r={R} className="rim" />
      {[60, 70].map((a) => {
        const [x, y] = at(a, 45);
        return (
          <text key={a} x={x + 3} y={y} className="tick">
            {a}°
          </text>
        );
      })}
      {rep.map((c) => {
        const [x, y] = at(c.lat, c.lon);
        return (
          <path key={`r${c.lat},${c.lon}`} d={`M${x} ${y - 5}L${x + 5} ${y}L${x} ${y + 5}L${x - 5} ${y}Z`} className="report">
            <title>{`${c.count} visitor report${c.count === 1 ? "" : "s"} (unverified)`}</title>
          </path>
        );
      })}
      {north.map((s) => {
        const [x, y] = at(s.lat, s.lon);
        return (
          <circle key={s.name} cx={x} cy={y} r={s.level === "likely" ? 4.5 : 3.5} className={`spot lvl-${s.level}`}>
            <title>{`${s.name}: ${s.overhead}% overhead`}</title>
          </circle>
        );
      })}
    </svg>
  );
}
