import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { getGrid, getNow } from "@/lib/api";
import { decodeGrid } from "@/lib/auroraMap";
import { verdictsFor } from "@/lib/verdict";
import { CITIES } from "@/lib/cities";
import { formatUTC, kpThirds } from "@/lib/format";
import { geomagneticLatitude, kpNeeded } from "@/lib/geomag";
import { Icon } from "@/components/Icon";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Where can you see the aurora tonight? Live odds for 119 places | SolarRadar",
  description:
    "Every aurora destination ranked by the geomagnetic activity it needs, against NOAA's live Kp forecast. Tromsø, Reykjavík, Fairbanks, Scotland, Tasmania and more.",
  alternates: { canonical: "/aurora" },
};

export default async function CitiesIndex() {
  const [now, grid] = await Promise.all([getNow(), getGrid()]);
  const n = now.ok ? now.data : null;
  // Live verdict for every place from one model grid (same rules as the API).
  let live: Map<string, string> | null = null;
  if (grid.ok && grid.data.data && grid.data.status !== "down" && grid.data.forecastTime) {
    try {
      const cells = decodeGrid(grid.data.data);
      live = new Map(verdictsFor(cells, CITIES, new Date(grid.data.forecastTime)).map((v) => [v.place.slug, v.level]));
    } catch {
      live = null;
    }
  }
  const happening = live ? [...live.values()].filter((l) => l === "likely" || l === "possible").length : null;
  const max24 = n?.kpOutlook.max24h?.kp ?? null;
  const kpNow = n?.kpEstimate.latest?.kp ?? null;
  const rows = CITIES.map((c) => {
    const gm = geomagneticLatitude(c.lat, c.lon);
    const need = kpNeeded(gm);
    const margin = max24 != null && need.reachable ? max24 - need.kp : null;
    return { c, gm, need, margin };
  }).sort((a, b) => a.need.kp - b.need.kp || Math.abs(b.gm) - Math.abs(a.gm));
  const inRange = rows.filter((r) => r.margin != null && r.margin >= 0).length;

  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 40 }}>
        <section className="section" style={{ paddingTop: 28 }}>
          <div className="label">Aurora by place</div>
          <h1 style={{ fontSize: "var(--step-4)", margin: "8px 0 12px" }}>Where can you see the aurora tonight?</h1>
          <p className="lede" style={{ fontSize: "var(--step-1)" }}>
            {max24 != null ? (
              <>
                NOAA&apos;s highest Kp forecast for the next 24 hours is <strong>{kpThirds(max24)}</strong>
                {kpNow != null && <> (now {kpThirds(kpNow)})</>}. That reaches <strong>{inRange}</strong> of the {CITIES.length} places below, if skies are dark
                and clear.
                {happening != null && (
                  <>
                    {" "}
                    Right now NOAA&apos;s live model gives a possible-or-better chance under a dark sky at <strong>{happening}</strong>.
                  </>
                )}
              </>
            ) : (
              "NOAA's Kp forecast is unavailable right now; the Kp each place needs is still shown."
            )}
          </p>
          <p className="provenance" style={{ marginTop: 8 }}>
            Kp needed: rule of thumb from each place&apos;s magnetic latitude (oval edge ≈ 66.5° − 2°·Kp). Forecast: NOAA SWPC
            {n?.kpOutlook.max24h && `, bin from ${formatUTC(n.kpOutlook.max24h.time)}`}. Open a place for clouds, darkness and the live model.
          </p>
        </section>
        <div className="panel table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Place</th>
                <th>Region</th>
                <th className="num">Magnetic lat.</th>
                <th className="num">Kp needed</th>
                <th>Right now</th>
                <th>Next 24 h</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, gm, need, margin }) => (
                <tr key={c.slug}>
                  <td>
                    <a href={`/aurora/${c.slug}`}>{c.name}</a>
                  </td>
                  <td className="muted">{c.region}</td>
                  <td className="num mono">{gm.toFixed(1)}°</td>
                  <td className="num">{need.reachable ? kpThirds(need.kp) : "> 9"}</td>
                  <td>
                    {live ? (
                      <span className={`small lvl-${live.get(c.slug)}`}>
                        {(() => {
                          const lv = live.get(c.slug) ?? "unlikely";
                          const word = { likely: "likely", possible: "possible", low: "small chance", unlikely: "–", not_now: "daylight" }[lv];
                          return lv === "likely" || lv === "possible" ? (
                            <>
                              <Icon name="live" size={10} /> {word}
                            </>
                          ) : lv === "low" ? (
                            <>
                              <Icon name="halfmoon" size={11} /> {word}
                            </>
                          ) : (
                            word
                          );
                        })()}
                      </span>
                    ) : (
                      <span className="faint">—</span>
                    )}
                  </td>
                  <td>
                    {margin == null ? (
                      <span className="faint">{need.reachable ? "—" : "out of range"}</span>
                    ) : margin >= 1 ? (
                      <span className="chip aurora">
                        <Icon name="live" size={10} /> in range
                      </span>
                    ) : margin >= 0 ? (
                      <span className="chip aurora">
                        <Icon name="live" size={10} /> just in range
                      </span>
                    ) : margin >= -1 ? (
                      <span className="chip warn">
                        <Icon name="halfmoon" size={11} /> camera only
                      </span>
                    ) : (
                      <span className="faint">needs {kpThirds(need.kp - (max24 ?? 0))} more</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
