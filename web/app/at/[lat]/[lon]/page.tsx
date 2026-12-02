import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { originFromHeaders } from "@/lib/site";
import { NightPlanner } from "@/components/NightPlanner";
import { SiteHeader } from "@/components/SiteHeader";
import { TonightCall } from "@/components/TonightCall";
import { HourStrip } from "@/components/HourStrip";
import { ShareButton } from "@/components/ShareButton";
import { HomeCard } from "@/components/HomeCard";
import { Icon } from "@/components/Icon";
import { getOutlook, getPoint } from "@/lib/api";
import { decide } from "@/lib/decision";
import { tonightHours } from "@/lib/hourly";
import { freshNights } from "@/lib/nights";
import { fmtClock, formatUTC, kpThirds, zoneName } from "@/lib/format";

// A shared place that isn't one of our city pages: /at/<lat>/<lon>?n=<name>.
// Whole degrees only (~100 km), like everywhere else. Not indexed — the URL
// space is unbounded; city pages are the search surface.

type Props = { params: Promise<{ lat: string; lon: string }>; searchParams: Promise<{ n?: string }> };

function parse(p: { lat: string; lon: string }) {
  const lat = Number(p.lat);
  const lon = Number(p.lon);
  if (!Number.isInteger(lat) || !Number.isInteger(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
const cleanName = (n: string | undefined, lat: number, lon: number) =>
  n
    ?.replace(/[^\p{L}\p{N} ,.'()-]/gu, "")
    .trim()
    .slice(0, 40) || `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const p = parse(await params);
  if (!p) return {};
  const name = cleanName((await searchParams).n, p.lat, p.lon);
  // Absolute, from the domain serving this request (this page is per-request anyway).
  const img = `${originFromHeaders(await headers())}/card/place?lat=${p.lat}&lon=${p.lon}&label=${encodeURIComponent(name)}&f=og`;
  const title = `Aurora tonight in ${name}`;
  return {
    title,
    description: `Live aurora odds for ${name}: tonight's call, the best hour, clouds and darkness, from NOAA's aurora model.`,
    robots: { index: false, follow: true },
    openGraph: { title, images: [{ url: img, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, images: [img] },
  };
}

export default async function AtPage({ params, searchParams }: Props) {
  const p = parse(await params);
  if (!p) notFound();
  const { lat, lon } = p;
  const name = cleanName((await searchParams).n, lat, lon);
  const [point, outlook] = await Promise.all([getPoint(lat, lon), getOutlook(lat, lon)]);
  const v = point.ok ? point.data.verdict : null;
  const local = point.ok ? point.data.local : null;
  // eslint-disable-next-line react-hooks/purity -- server render time
  const renderMs = Date.now();
  // A cached outlook can still lead with the night that just ended (lib/nights).
  const o = outlook.ok ? { ...outlook.data, nights: freshNights(outlook.data.nights, renderMs) } : null;
  const tz = o?.timezone ?? "UTC";
  const hourMs = Math.floor(renderMs / 3600_000) * 3600_000;
  const cloudNow = o?.clouds?.hours.find((h) => Math.floor(Date.parse(h.time) / 3600_000) * 3600_000 === hourMs)?.total ?? null;
  const hours = o ? tonightHours(renderMs, o.nights[0] ?? null, o.clouds?.hours ?? [], lat, lon) : [];
  const best = hours.find((h) => h.best) ?? null;
  const call = o ? decide(v, o.nights[0] ?? null, cloudNow, o.clouds?.hours ?? [], local?.kpNeeded ?? o.kpNeeded ?? null, tz, best) : null;
  const bestStr = best ? `${fmtClock(best.time, tz)} ${zoneName(tz)}` : null;
  const live = `/?lat=${lat}&lon=${lon}&label=${encodeURIComponent(name)}`;

  return (
    <div className="app">
      <SiteHeader share={<ShareButton place={{ lat, lon, label: name }} call={call} best={bestStr} />} />
      <main id="main" className="wrap" style={{ paddingBottom: 40 }}>
        <div className="place-bar" role="group" aria-label="Place">
          <div className="place-card current">
            <span className="label">
              <Icon name="locate" size={12} /> Showing · shared place
            </span>
            <strong className="pb-name">{name}</strong>
            <span className="pb-sub">
              {Math.abs(lat)}°{lat >= 0 ? "N" : "S"} {Math.abs(lon)}°{lon >= 0 ? "E" : "W"} (~100 km area)
              {tz !== "UTC" ? ` · ${tz.split("/").pop()!.replace(/_/g, " ")} time` : ""}
            </span>
            <a className="linkish pb-act" href={live}>
              Live view →
            </a>
          </div>
          <HomeCard />
        </div>
        <section className="section" style={{ paddingTop: 12 }}>
          <div className="label">
            {lat < 0 ? "Southern" : "Northern"} lights · {Math.abs(lat)}°{lat >= 0 ? "N" : "S"} {Math.abs(lon)}°{lon >= 0 ? "E" : "W"} (~100 km area)
          </div>
          <h1 style={{ fontSize: "clamp(2rem, 8vw, var(--step-4))", margin: "8px 0 12px", textWrap: "balance" }}>Aurora tonight in {name}</h1>
          {v ? (
            <p style={{ fontSize: "var(--step-1)", maxWidth: "60ch" }}>
              <strong className={`lvl-${v.level}`}>{v.headline}.</strong> <span className="muted">{v.reason}</span>
            </p>
          ) : (
            <p className="unavailable">The live aurora model is unavailable right now; the outlook below still uses NOAA&apos;s Kp forecast.</p>
          )}
          <div className="place-line hero-actions">
            <ShareButton place={{ lat, lon, label: name }} call={call} best={bestStr} label={`Share ${name}'s forecast`} className="button primary" />
            <a className="button" href={live}>
              Open the live sky view →
            </a>
          </div>
          <div style={{ maxWidth: 760 }}>
            {call && <TonightCall d={call} />}
            <HourStrip hours={hours} nowMs={renderMs} tz={tz} />
          </div>
          <p className="provenance" style={{ marginTop: 10 }}>
            {v && `NOAA OVATION for ${formatUTC(v.forecastTime)}. `}
            {local && `Kp needed here ≈ ${kpThirds(local.kpNeeded)}. `}Times {zoneName(tz)}.{best && ` Best hour ${fmtClock(best.time, tz)}.`}
          </p>
        </section>
        <section className="section" aria-labelledby="h-n">
          <h2 id="h-n" style={{ fontSize: "var(--step-2)", marginBottom: 14 }}>
            The next 3 nights in {name}
          </h2>
          <NightPlanner outlook={o} placeTz={tz} now={null} />
        </section>
      </main>
    </div>
  );
}
