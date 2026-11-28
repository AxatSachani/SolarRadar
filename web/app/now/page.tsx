import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { ShareSheet } from "@/components/ShareSheet";
import { nowCard } from "@/lib/cardData";
import { getSightings } from "@/lib/api";
import { INTENSITY } from "@/lib/sightings";
import { distanceBearing } from "@/lib/sky";
import { CITIES } from "@/lib/cities";
import { formatUTC } from "@/lib/format";

// "Where is the aurora right now?" — every place on our list with a chance
// AND a dark sky, from the live OVATION run (same rules as the dashboard).
// Static, revalidated every 2 minutes: the page people pass around in a storm.
export const revalidate = 120;

export const metadata: Metadata = {
  title: "Where is the aurora right now? Live list",
  description: "Live list of places where the northern or southern lights are possible right now, from NOAA's aurora model, updated every few minutes.",
  openGraph: { images: [{ url: "/card/now?f=og", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", images: ["/card/now?f=og"] },
};

const WORD: Record<string, string> = { likely: "Likely overhead", possible: "Possible", low: "Low chance / camera" };

export default async function NowPage() {
  const [d, sres] = await Promise.all([nowCard(60), getSightings()]);
  const reports = sres.ok && sres.data.enabled ? sres.data.cells : null;
  // Friendly name: nearest listed place within 150 km, else coordinates.
  const nameOf = (lat: number, lon: number) => {
    let best: { n: string; km: number } | null = null;
    for (const c of CITIES) {
      const km = distanceBearing(lat, lon, c.lat, c.lon).km;
      if (km < 150 && (!best || km < best.km)) best = { n: c.name, km };
    }
    return best ? `near ${best.n}` : `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`;
  };
  // eslint-disable-next-line react-hooks/purity -- server render time
  const renderMs = Date.now();
  const slug = new Map(CITIES.map((c) => [c.name, c.slug]));
  const all = d ? d : null;
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 40 }}>
        <section className="section" style={{ paddingTop: 20, maxWidth: "var(--measure)" }}>
          <div className="label">Live · NOAA OVATION</div>
          <h1 style={{ fontSize: "var(--step-4)", margin: "8px 0 12px" }}>Where is the aurora right now?</h1>
          {!all ? (
            <p className="unavailable">NOAA&apos;s aurora model is unavailable right now, so we can&apos;t list places. This page updates every 2 minutes.</p>
          ) : (
            <>
              <p className="lede">
                {all.total > 0
                  ? `${all.total} of our ${CITIES.length} places have a chance of aurora and a dark sky right now.`
                  : "None of our places has both a chance of aurora and a dark sky right now."}{" "}
                Model run for {formatUTC(all.asOf)}; refreshed every 2 minutes. Modeled, not a promise.
              </p>
              <div className="place-line" style={{ margin: "14px 0 20px" }}>
                <ShareSheet
                  kind="now"
                  path="/now"
                  name="aurora-now"
                  text={all.total ? `Aurora possible right now in ${all.spots.slice(0, 3).map((s) => s.name).join(", ")} (NOAA model). Live list:` : "Where is the aurora right now? Live list from NOAA's model:"}
                  defaultFormat="square"
                  className="button primary"
                />
                <a className="button" href="/">
                  Check my own sky →
                </a>
              </div>
              <ol className="now-list">
                {all.spots.map((s) => (
                  <li key={s.name} className={`lvl-row lvl-${s.level}`}>
                    <span className="dot" aria-hidden="true" />
                    <a href={slug.has(s.name) ? `/aurora/${slug.get(s.name)}` : "/"}>
                      <strong>{s.name}</strong> <span className="muted">{s.region}</span>
                    </a>
                    <span className="small">
                      {WORD[s.level]} · {s.overhead}% overhead
                    </span>
                  </li>
                ))}
              </ol>
              {all.total > all.spots.length && <p className="small faint">Top {all.spots.length} shown; the live dashboard lists every place.</p>}
            </>
          )}
          <h2 style={{ fontSize: "var(--step-2)", margin: "32px 0 6px" }}>Visitor reports, last 3 hours</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            People tapping &quot;I see aurora&quot; on SolarRadar. <strong>Unverified</strong> and never used in any forecast; ~100 km areas.
          </p>
          {!reports ? (
            <p className="unavailable">Visitor reports are unavailable right now.</p>
          ) : reports.length === 0 ? (
            <p className="small faint">No reports in the last 3 hours.</p>
          ) : (
            <ol className="now-list">
              {reports.slice(0, 20).map((c) => (
                <li key={`${c.lat},${c.lon}`} className={`lvl-row ${c.strongest === "camera" ? "lvl-low" : "lvl-possible"}`}>
                  <span className="dot" aria-hidden="true" />
                  <span>
                    <strong>
                      {c.count} report{c.count === 1 ? "" : "s"}
                    </strong>{" "}
                    <span className="muted">{nameOf(c.lat, c.lon)}</span>
                  </span>
                  <span className="small">
                    strongest: {INTENSITY[c.strongest].label.toLowerCase()} · {Math.max(0, Math.round((renderMs - Date.parse(c.latest)) / 60_000))} min ago
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </div>
  );
}
