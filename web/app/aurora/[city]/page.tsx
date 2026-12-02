import type { Metadata } from "next";
import { Icon } from "@/components/Icon";
import { HomeCard } from "@/components/HomeCard";
import { notFound } from "next/navigation";
import { NightPlanner } from "@/components/NightPlanner";
import { SiteHeader } from "@/components/SiteHeader";
import { getNow, getOutlook, getPoint } from "@/lib/api";
import { citiesBySlug, nearby, type City } from "@/lib/cities";
import { fmtClock, formatUTC, kpThirds, nightName, zoneName } from "@/lib/format";
import type { OutlookResponse } from "@/lib/types";
import { TonightCall } from "@/components/TonightCall";
import { CopySnippet } from "@/components/CopySnippet";
import { ShareButton } from "@/components/ShareButton";
import { HourStrip } from "@/components/HourStrip";
import { decide } from "@/lib/decision";
import { tonightHours } from "@/lib/hourly";
import { bestNightIndex, freshNights } from "@/lib/nights";

// Rendered on first request, then regenerated at most every 5 minutes (ISR):
// real data, crawlable, and cheap at storm-time traffic (CLAUDE.md §7, §8).
export const revalidate = 300;
export async function generateStaticParams() {
  return []; // all cities at runtime; unknown slugs 404 below
}

type Props = { params: Promise<{ city: string }> };

function lights(c: City) {
  return c.lat < 0 ? "Southern lights" : "Northern lights";
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = citiesBySlug.get((await params).city);
  if (!c) return {};
  const title = `${lights(c)} in ${c.name} tonight: live aurora forecast`;
  return {
    title: `${title} | SolarRadar`,
    description: `Can you see the aurora in ${c.name}, ${c.region} tonight? Live odds from NOAA's aurora model, the Kp ${c.name} needs, darkness, moonlight and clouds for the next three nights.`,
    alternates: { canonical: `/aurora/${c.slug}` },
    openGraph: { title, type: "article", url: `/aurora/${c.slug}` },
  };
}

// Same "best night" rule as the dashboard (lib/nights): level, then clouds, then Kp.
function bestNight(o: OutlookResponse | null) {
  if (!o) return null;
  const i = bestNightIndex(o.nights, o.clouds?.nights ?? null);
  return i >= 0 ? o.nights[i] : null;
}

export default async function CityPage({ params }: Props) {
  const c = citiesBySlug.get((await params).city);
  if (!c) notFound();
  const lat = Math.round(c.lat);
  const lon = Math.round(c.lon);
  const [point, outlook, now] = await Promise.all([getPoint(lat, lon), getOutlook(lat, lon), getNow()]);
  const v = point.ok ? point.data.verdict : null;
  const local = point.ok ? point.data.local : null;
  // eslint-disable-next-line react-hooks/purity -- server render time
  const renderMs = Date.now();
  // A cached outlook can still lead with the night that just ended (lib/nights).
  const o = outlook.ok ? { ...outlook.data, nights: freshNights(outlook.data.nights, renderMs) } : null;
  const n = now.ok ? now.data : null;
  const best = bestNight(o);
  const zn = zoneName(c.tz);
  const hemi = c.lat < 0 ? "south" : "north";
  const hourMs = Math.floor(renderMs / 3600_000) * 3600_000;
  const cloudNow = o?.clouds?.hours.find((h) => Math.floor(Date.parse(h.time) / 3600_000) * 3600_000 === hourMs)?.total ?? null;
  const hours = o ? tonightHours(renderMs, o.nights[0] ?? null, o.clouds?.hours ?? [], lat, lon) : [];
  const bestHour = hours.find((h) => h.best) ?? null;
  const bestStr = bestHour ? `${fmtClock(bestHour.time, c.tz)} ${zn}` : null;
  const sharePlace = { lat, lon, label: `${c.name}, ${c.region}` };
  const call = o
    ? decide(v, o.nights[0] ?? null, cloudNow, o.clouds?.hours ?? [], local?.kpNeeded ?? o.kpNeeded ?? null, c.tz, hours.find((h) => h.best) ?? null)
    : null;

  // Structured data: a web page about a place (helps search engines show it).
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${lights(c)} in ${c.name} tonight`,
    about: { "@type": "Place", name: `${c.name}, ${c.region}`, geo: { "@type": "GeoCoordinates", latitude: c.lat, longitude: c.lon } },
    dateModified: n?.generatedAt,
    isPartOf: { "@type": "WebSite", name: "SolarRadar" },
  };

  return (
    <div className="app">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <SiteHeader share={<ShareButton place={sharePlace} call={call} best={bestStr} />} />
      <main id="main" className="wrap" style={{ paddingBottom: 40 }}>
        <nav className="small faint" style={{ paddingTop: 20 }} aria-label="Breadcrumb">
          <a href="/">SolarRadar</a> / <a href="/aurora">Aurora by city</a> / {c.name}
        </nav>
        <div className="place-bar" role="group" aria-label="Place">
          <div className="place-card current">
            <span className="label">
              <Icon name="locate" size={12} /> Showing · city page
            </span>
            <strong className="pb-name">{c.name}</strong>
            <span className="pb-sub">
              {c.region} · {Math.abs(c.lat).toFixed(1)}°{c.lat >= 0 ? "N" : "S"} {Math.abs(c.lon).toFixed(1)}°{c.lon >= 0 ? "E" : "W"} ·{" "}
              {c.tz.split("/").pop()!.replace(/_/g, " ")} time
            </span>
            <a className="linkish pb-act" href="/aurora">
              Other cities
            </a>
          </div>
          <HomeCard />
        </div>
        <section className="section city-hero" style={{ paddingTop: 12 }}>
          <div className="city-main">
            <div className="label">
              {c.region} · {Math.abs(c.lat).toFixed(1)}°{c.lat >= 0 ? "N" : "S"} {Math.abs(c.lon).toFixed(1)}°{c.lon >= 0 ? "E" : "W"}
            </div>
            <h1 style={{ fontSize: "clamp(2rem, 8vw, var(--step-4))", margin: "8px 0 12px", textWrap: "balance" }}>
              {lights(c)} in {c.name} tonight
            </h1>
            {v ? (
              <p style={{ fontSize: "var(--step-1)", maxWidth: "60ch" }}>
                <strong className={`lvl-${v.level}`}>{v.headline}.</strong> <span className="muted">{v.reason}</span>
              </p>
            ) : (
              <p className="unavailable">The live aurora model is unavailable right now; the outlook below still uses NOAA&apos;s Kp forecast.</p>
            )}
            <div className="place-line hero-actions">
              <ShareButton place={sharePlace} call={call} best={bestStr} label={`Share ${c.name}'s forecast`} className="button primary" />
              <a className="button" href={`/?city=${c.slug}`}>
                Open the live sky view →
              </a>
            </div>
            <div>
              {call && <TonightCall d={call} />}
              <HourStrip hours={hours} nowMs={renderMs} tz={c.tz} />
            </div>
          </div>
          <aside className="panel city-side" aria-labelledby="h-now">
            <h2 id="h-now" className="city-side-h">
              Right now in {c.name}
            </h2>
            <div className="stats city-stats">
              <div className="stat">
                <span className="label">Kp needed here</span>
                <span className="v">{local ? (local.reachable ? `≈ ${kpThirds(local.kpNeeded)}` : "> 9") : "—"}</span>
                <span className="m">magnetic latitude {local ? `${local.geomagneticLat.toFixed(1)}°` : "—"}</span>
              </div>
              <div className="stat">
                <span className="label">Kp now</span>
                <span className="v">{n?.kpEstimate.latest ? kpThirds(n.kpEstimate.latest.kp) : "—"}</span>
                <span className="m">NOAA 1-minute estimate</span>
              </div>
              <div className="stat">
                <span className="label">Dark sky</span>
                <span className="v">{local?.darkNow ? "now" : local?.nextDarkStart ? fmtClock(local.nextDarkStart, c.tz) : "none"}</span>
                <span className="m">{local?.nextDarkEnd ? `until ${fmtClock(local.nextDarkEnd, c.tz)} ${zn}` : "Sun stays above −12°"}</span>
              </div>
              <div className="stat">
                <span className="label">Moon</span>
                <span className="v">{local ? `${Math.round(local.moon.illumination * 100)}%` : "—"}</span>
                <span className="m">{local ? `${local.moonPhase}, ${local.moon.altitude > 0 ? "up" : "down"}` : ""}</span>
              </div>
              <div className="stat">
                <span className="label">Best of the next 3 nights</span>
                <span className="v" style={{ fontSize: "var(--step-1)" }}>
                  {best?.best && best.best.level !== "unlikely" && o
                    ? `${nightName(best.date, o.nights[0].date)} ${fmtClock(best.best.start, c.tz)}`
                    : "No good window"}
                </span>
                <span className="m">{best?.best ? `NOAA Kp ${kpThirds(best.best.kp)} ${best.best.kind}` : ""}</span>
              </div>
            </div>
            <p className="provenance" style={{ marginTop: 10 }}>
              {v && `Aurora model: NOAA OVATION for ${formatUTC(v.forecastTime)}. `}Kp needed: rule of thumb from magnetic latitude. Times in{" "}
              {c.tz.replace("_", " ")} ({zn}). Page refreshed {n ? formatUTC(n.generatedAt) : "—"}.
            </p>
          </aside>
        </section>

        <section className="section" aria-labelledby="h-n">
          <h2 id="h-n" style={{ fontSize: "var(--step-2)", marginBottom: 14 }}>
            The next 3 nights in {c.name}
          </h2>
          <NightPlanner outlook={o} placeTz={c.tz} now={null} />
        </section>

        <div className="city-pair">
          <section className="section panel" aria-labelledby="h-w">
            <h2 id="h-w" style={{ fontSize: "var(--step-2)", marginBottom: 10 }}>
              How often can you see the aurora from {c.name}?
            </h2>
            {local && (
              <p className="muted">
                Aurora follows Earth&apos;s magnetic field, not geography. {c.name} sits at {local.geomagneticLat.toFixed(1)}° magnetic latitude, so{" "}
                {!local.reachable
                  ? "the auroral oval would have to reach farther than even a Kp 9 storm usually pushes it. Sightings here are historic events."
                  : local.kpNeeded < 1
                    ? "it is under or beside the auroral oval on most nights: any clear, dark night can show aurora."
                    : local.kpNeeded < 4
                      ? `the oval reaches it at roughly Kp ${kpThirds(local.kpNeeded)}, which happens on many nights each month.`
                      : local.kpNeeded < 6
                        ? `the oval needs to reach about Kp ${kpThirds(local.kpNeeded)}, a minor storm: a few times a month near solar maximum, mostly low on the ${hemi}ern horizon.`
                        : `it takes about Kp ${kpThirds(local.kpNeeded)}, a strong storm. Those come a handful of times a year near solar maximum; watch for CME warnings.`}{" "}
                Look {hemi}, away from city lights, after dark, and give your eyes 15 minutes. A phone camera on night mode often shows colour the eye
                can&apos;t.
              </p>
            )}
          </section>

          <section className="section panel" aria-labelledby="h-embed">
            <h2 id="h-embed" style={{ fontSize: "var(--step-1)", marginBottom: 8 }}>
              Show live odds for {c.name} on your site
            </h2>
            <p className="small muted" style={{ marginBottom: 8 }}>
              Free for tour operators, hotels and blogs. It updates itself and links back here.
            </p>
            <CopySnippet
              template={`<iframe src="{origin}/embed/${c.slug}" width="440" height="170" style="border:0" title="Aurora forecast for ${c.name}" loading="lazy"></iframe>`}
              label="Copy code"
            />
          </section>
        </div>

        <section className="section" aria-labelledby="h-near">
          <h2 id="h-near" style={{ fontSize: "var(--step-1)", marginBottom: 10 }}>
            Nearby
          </h2>
          <div className="place-line">
            {nearby(c).map((x) => (
              <a key={x.slug} className="button" href={`/aurora/${x.slug}`}>
                {x.name}
              </a>
            ))}
            <a className="button ghost" href="/aurora">
              All places →
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
