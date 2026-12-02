import type { Metadata } from "next";
import { Article, LiveBox } from "@/components/Article";
import { getNow } from "@/lib/api";
import { formatUTC, kpThirds } from "@/lib/format";
import { GREAT_STORMS as STORMS } from "@/lib/greatStorms";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "The great geomagnetic storms, and how today compares | SolarRadar",
  description: "Carrington 1859, Québec 1989, Halloween 2003 and the May 2024 G5 storm, compared with today's live Dst and Kp.",
  alternates: { canonical: "/learn/great-storms" },
};

export default async function GreatStorms() {
  const now = await getNow();
  const n = now.ok ? now.data : null;
  const dst = n?.dst.latest?.dst ?? null;
  const min24 = n?.dst.min24h?.dst ?? null;
  const scale = Math.max(1, ...STORMS.map((s) => -s.dst));
  return (
    <Article slug="great-storms" kicker="Learn · history">
      <p>
        Geomagnetic storms are measured most directly by <strong>Dst</strong>, the dip in Earth&apos;s horizontal magnetic field near the equator caused by the
        ring current. Quiet days sit near 0 nT; −50 nT is a moderate storm, −100 nT intense, and the great storms of history went far beyond.
      </p>
      <LiveBox>
        <p>
          {dst != null ? (
            <>
              Dst now: <strong>{Math.round(dst)} nT</strong>
              {min24 != null && <> (lowest in 24 h: {Math.round(min24)} nT)</>}, measured {formatUTC(n!.dst.latest!.time)}.{" "}
            </>
          ) : (
            "Live Dst is unavailable right now. "
          )}
          {n?.kpEstimate.latest && <>Kp is about {kpThirds(n.kpEstimate.latest.kp)}.</>}
        </p>
      </LiveBox>
      <div className="panel" style={{ margin: "16px 0" }} role="img" aria-label="Bar chart comparing today's Dst with historic storms">
        {[
          { name: "Today (lowest in 24 h)", dst: min24 ?? dst ?? 0, note: "live" },
          ...STORMS.map((s) => ({ name: `${s.name} (${s.date.split(" ").pop()})`, dst: s.dst, note: s.dstNote })),
        ].map((s) => (
          <div key={s.name} className="prob-row" style={{ gridTemplateColumns: "13rem 1fr 4.5rem", marginBottom: 6 }}>
            <span className="small">{s.name}</span>
            <span className="prob-bar">
              <i
                style={{
                  width: `${Math.min(100, (Math.max(0, -s.dst) / scale) * 100)}%`,
                  background: s.note === "live" ? "var(--accent)" : "var(--aurora-high)",
                }}
              />
            </span>
            <span className="mono small" style={{ textAlign: "right" }}>
              {Math.round(s.dst)} nT
            </span>
          </div>
        ))}
        <p className="provenance">Carrington shown at the conservative end of its estimates. Historic values: Kyoto WDC and published reconstructions.</p>
      </div>
      {STORMS.map((s) => (
        <section key={s.name}>
          <h2>
            {s.name} · {s.date}
          </h2>
          <p>{s.text}</p>
          <p className="small faint">Strength: {s.dstNote}.</p>
        </section>
      ))}
      <h2>Could it happen again?</h2>
      <p>
        Yes. Storms like 1989 happen a few times per solar cycle; Carrington-class events are thought to be rarer, perhaps one every century or two. We are near
        solar maximum, when the biggest flares and CMEs are most frequent. SolarRadar&apos;s alerts and the CME tracker are how you&apos;d hear about one here
        first, with NOAA&apos;s watches a day or two ahead.
      </p>
    </Article>
  );
}
