import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getNow, getPoint } from "@/lib/api";
import { citiesBySlug } from "@/lib/cities";
import { fmtClock, formatUTC, kpThirds, zoneName } from "@/lib/format";
import { Icon } from "@/components/Icon";

// Embeddable live widget (framable by any site, see next.config): the live
// verdict for one place, every value timestamped, linking back to the full page.
export const revalidate = 120;
export async function generateStaticParams() {
  return [];
}
export const metadata: Metadata = { robots: { index: false } };

const WORD: Record<string, string> = { likely: "Likely now", possible: "Possible now", low: "Low chance", unlikely: "Unlikely now", not_now: "Too bright now" };

export default async function Embed({ params }: { params: Promise<{ city: string }> }) {
  const c = citiesBySlug.get((await params).city);
  if (!c) notFound();
  const [point, now] = await Promise.all([getPoint(Math.round(c.lat), Math.round(c.lon)), getNow()]);
  // Feed health is shown, never hidden: a stale model or Kp is labeled.
  const v = point.ok ? point.data.verdict : null;
  const modelStatus = point.ok ? point.data.status : "down";
  const local = point.ok ? point.data.local : null;
  const kpPoint = now.ok && now.data.kpEstimate.status !== "down" ? now.data.kpEstimate.latest : null;
  const kpStale = now.ok && now.data.kpEstimate.status === "stale";
  return (
    <main className="embed">
      {/* Blend into the host page: only the card is opaque. */}
      <style>{"html,body{background:transparent!important}"}</style>
      <a href={`/aurora/${c.slug}`} target="_blank" rel="noopener" className="embed-card">
        <span className="label">Aurora · {c.name}</span>
        <span className={`verdict-level lvl-${v?.level ?? "unlikely"}`}>{v ? WORD[v.level] : "Model unavailable"}</span>
        {v && modelStatus === "stale" && (
          <span className="asof stale">
            <Icon name="warn" size={12} /> Model run out of date ({formatUTC(v.forecastTime)})
          </span>
        )}
        <span className="embed-row">
          <span>
            <b>{v ? `${Math.max(v.overheadProbability, v.horizonProbability)}%` : "—"}</b> model
          </span>
          <span>
            Kp <b>{kpPoint ? kpThirds(kpPoint.kp) : "—"}</b>
            {kpPoint && ` est. ${formatUTC(kpPoint.time)}${kpStale ? " (old)" : ""}`} / needs{" "}
            <b>{local ? (local.reachable ? kpThirds(local.kpNeeded) : ">9") : "—"}</b>
          </span>
          <span>
            {local?.darkNow
              ? `dark until ${local.nextDarkEnd ? fmtClock(local.nextDarkEnd, c.tz) : "—"} ${zoneName(c.tz)}`
              : local?.nextDarkStart
                ? `dark from ${fmtClock(local.nextDarkStart, c.tz)}`
                : "no dark sky"}
          </span>
        </span>
        <span className="provenance">NOAA OVATION {v ? formatUTC(v.forecastTime) : ""} · SolarRadar live forecast →</span>
      </a>
    </main>
  );
}
