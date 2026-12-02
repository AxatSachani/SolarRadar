import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { getNow } from "@/lib/api";
import { formatUTC, kpThirds } from "@/lib/format";
import type { FeedStatus } from "@/lib/types";
import { Icon } from "@/components/Icon";

// "Verify our data": every feed's health and source, plus our headline values
// next to links to NOAA's own pages, so anyone can spot-check us (CLAUDE.md §6).
export const revalidate = 30;
export const metadata: Metadata = {
  title: "Data status & verification | SolarRadar",
  description: "Every data feed SolarRadar uses, how fresh it is, where it comes from, and links to check our numbers against NOAA.",
  alternates: { canonical: "/status" },
};

type Health = {
  version: string;
  generatedAt: string;
  feeds: {
    id: string;
    status: FeedStatus;
    dataTime: string | null;
    dataAgeSeconds: number | null;
    lastSuccess: string | null;
    consecutiveFailures: number;
    lastError?: string;
    rejectedRows: number;
    staleAfterSeconds: number;
    cadenceSeconds: number;
    source: string;
  }[];
};

const INGEST = process.env.INGEST_URL ?? "http://localhost:8080";

async function getHealth(): Promise<Health | null> {
  try {
    const r = await fetch(`${INGEST}/v1/health`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    return r.ok ? ((await r.json()) as Health) : null;
  } catch {
    return null;
  }
}

const dur = (s: number) =>
  s >= 86400 ? `${Math.round(s / 86400)} d` : s >= 3600 ? `${Math.round(s / 3600)} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`;
const WORD: Record<FeedStatus, string> = { fresh: "live", stale: "out of date", down: "unavailable" };

export default async function Status() {
  const [h, now] = await Promise.all([getHealth(), getNow()]);
  const n = now.ok ? now.data : null;
  const fresh = h?.feeds.filter((f) => f.status === "fresh").length ?? 0;
  const checks: { what: string; ours: string; when?: string | null; noaa: string; url: string }[] = n
    ? [
        {
          what: "Planetary Kp (last 3-hour value)",
          ours: n.kp.latest ? kpThirds(n.kp.latest.kp) : "—",
          when: n.kp.latest?.time,
          noaa: "SWPC Planetary K-index",
          url: "https://www.swpc.noaa.gov/products/planetary-k-index",
        },
        {
          what: "Solar wind speed / Bz",
          ours: `${n.solarWind.speed != null ? Math.round(n.solarWind.speed) + " km/s" : "—"} / ${n.solarWind.bzGsm != null ? n.solarWind.bzGsm.toFixed(1) + " nT" : "—"}`,
          when: n.solarWind.magTime,
          noaa: "SWPC Real Time Solar Wind",
          url: "https://www.swpc.noaa.gov/products/real-time-solar-wind",
        },
        {
          what: "X-ray class",
          ours: n.xray.class ?? "—",
          when: n.xray.time,
          noaa: "SWPC GOES X-ray Flux",
          url: "https://www.swpc.noaa.gov/products/goes-x-ray-flux",
        },
        {
          what: "Hemispheric power (north)",
          ours: n.hemiPower.north != null ? `${Math.round(n.hemiPower.north)} GW` : "—",
          when: n.hemiPower.dataTime,
          noaa: "SWPC Aurora 30-minute forecast",
          url: "https://www.swpc.noaa.gov/products/aurora-30-minute-forecast",
        },
        {
          what: "Protons ≥10 MeV",
          ours: n.protons.p10 != null ? `${n.protons.p10.toPrecision(2)} pfu` : "—",
          when: n.protons.time,
          noaa: "SWPC GOES Proton Flux",
          url: "https://www.swpc.noaa.gov/products/goes-proton-flux",
        },
        {
          what: "NOAA scales today",
          ours: (() => {
            const d = n.scales.days?.find((x) => x.offset === 0);
            return d ? `R${d.r ?? 0} S${d.s ?? 0} G${d.g ?? 0}` : "—";
          })(),
          when: n.scales.dataTime,
          noaa: "SWPC NOAA Scales",
          url: "https://www.swpc.noaa.gov/noaa-scales-explanation",
        },
      ]
    : [];
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 48 }}>
        <section className="section" style={{ paddingTop: 28 }}>
          <div className="label">Transparency</div>
          <h1 style={{ fontSize: "var(--step-3)", margin: "8px 0 10px" }}>Data status &amp; verification</h1>
          <p className="lede">
            {h ? `${fresh} of ${h.feeds.length} feeds are live right now.` : "The data service is not responding."} SolarRadar never fills a gap with a guess:
            if a feed is late the site says so, with the reading&apos;s age. Check any number below against the source.
          </p>
        </section>

        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head">
            <h3>Spot-check our numbers against NOAA</h3>
            {n && <span className="chip">our snapshot {formatUTC(n.generatedAt)}</span>}
          </div>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Value</th>
                  <th>SolarRadar</th>
                  <th>Measured</th>
                  <th>Compare with</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.what}>
                    <td>{c.what}</td>
                    <td className="mono">{c.ours}</td>
                    <td className="mono faint">{c.when ? formatUTC(c.when) : "—"}</td>
                    <td>
                      <a href={c.url} target="_blank" rel="noreferrer">
                        {c.noaa} <Icon name="external" size={12} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Every feed</h3>
            {h && (
              <span className="chip">
                API {h.version} · checked {formatUTC(h.generatedAt)}
              </span>
            )}
          </div>
          {h ? (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Feed</th>
                    <th>Status</th>
                    <th className="num">Data age</th>
                    <th className="num">Polled every</th>
                    <th className="num">Stale after</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {h.feeds.map((f) => (
                    <tr key={f.id}>
                      <td className="mono">{f.id}</td>
                      <td>
                        <span className={`chip ${f.status === "fresh" ? "ok" : f.status === "stale" ? "warn" : "danger"}`}>{WORD[f.status]}</span>
                        {f.consecutiveFailures > 0 && (
                          <div className="small faint">
                            {f.consecutiveFailures} failed polls{f.lastError ? `: ${f.lastError}` : ""}
                          </div>
                        )}
                        {f.rejectedRows > 0 && <div className="small faint">{f.rejectedRows} rows rejected by validation</div>}
                      </td>
                      <td className="num mono">{f.dataAgeSeconds != null ? dur(f.dataAgeSeconds) : "—"}</td>
                      <td className="num mono">{dur(f.cadenceSeconds)}</td>
                      <td className="num mono">{dur(f.staleAfterSeconds)}</td>
                      <td className="small" style={{ wordBreak: "break-all" }}>
                        <a href={f.source} target="_blank" rel="noreferrer">
                          {f.source.replace(/^https:\/\//, "")}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="unavailable">The data service did not respond.</p>
          )}
          <p className="provenance" style={{ marginTop: 8 }}>
            Data age is measured from the data&apos;s own timestamp (or the last successful poll for event lists). Raw JSON:{" "}
            <a href="/api/v1/health">/api/v1/health</a>. Licences and attribution: SOURCES.md in the repository.
          </p>
        </div>
      </main>
    </div>
  );
}
