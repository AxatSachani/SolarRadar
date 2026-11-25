import type { Metadata } from "next";
import { Article, LiveBox } from "@/components/Article";
import { getNow } from "@/lib/api";
import { formatUTC, kpThirds } from "@/lib/format";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "The great geomagnetic storms, and how today compares | SolarRadar",
  description: "Carrington 1859, Québec 1989, Halloween 2003 and the May 2024 G5 storm, compared with today's live Dst and Kp.",
  alternates: { canonical: "/learn/great-storms" },
};

// Historic minimum Dst values: published estimates; older ones are uncertain.
const STORMS = [
  { name: "Carrington Event", date: "1–2 Sep 1859", dst: -850, dstNote: "estimates range from about −850 to −1,750 nT", text: "Aurora was reported from the Caribbean and other low-latitude places; telegraph systems failed or ran on induced current alone. It followed the first observed solar flare, seen by Richard Carrington and Richard Hodgson." },
  { name: "Québec blackout", date: "13–14 Mar 1989", dst: -589, dstNote: "Kyoto Dst minimum −589 nT", text: "Induced currents collapsed the Hydro-Québec grid in about 90 seconds, leaving roughly six million people without power for about nine hours. Aurora was seen far south across North America." },
  { name: "Halloween storms", date: "29–31 Oct 2003", dst: -383, dstNote: "Kyoto Dst about −383 nT", text: "A burst of major flares, including on 4 November the strongest X-ray flare on record (it saturated the GOES sensors). The storms reached G5; a power outage hit Malmö, Sweden, and aircraft were rerouted away from the poles." },
  { name: "Gannon storm", date: "10–11 May 2024", dst: -412, dstNote: "Kyoto Dst about −412 nT", text: "The first G5 storm since 2003, with Kp 9. Aurora was photographed across Europe, much of the United States and far into the southern hemisphere, often by people who had never seen it before." },
];

export default async function GreatStorms() {
  const now = await getNow();
  const n = now.ok ? now.data : null;
  const dst = n?.dst.latest?.dst ?? null;
  const min24 = n?.dst.min24h?.dst ?? null;
  const scale = Math.max(1, ...STORMS.map((s) => -s.dst));
  return (
    <Article slug="great-storms" kicker="Learn · history">
      <p>
        Geomagnetic storms are measured most directly by <strong>Dst</strong>, the dip in Earth&apos;s horizontal magnetic field near
        the equator caused by the ring current. Quiet days sit near 0 nT; −50 nT is a moderate storm, −100 nT intense, and the great
        storms of history went far beyond.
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
        {[{ name: "Today (lowest in 24 h)", dst: min24 ?? dst ?? 0, note: "live" }, ...STORMS.map((s) => ({ name: `${s.name} (${s.date.split(" ").pop()})`, dst: s.dst, note: s.dstNote }))].map((s) => (
          <div key={s.name} className="prob-row" style={{ gridTemplateColumns: "13rem 1fr 4.5rem", marginBottom: 6 }}>
            <span className="small">{s.name}</span>
            <span className="prob-bar">
              <i style={{ width: `${Math.min(100, (Math.max(0, -s.dst) / scale) * 100)}%`, background: s.note === "live" ? "var(--accent)" : "var(--aurora-high)" }} />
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
        Yes. Storms like 1989 happen a few times per solar cycle; Carrington-class events are thought to be rarer, perhaps one every
        century or two. We are near solar maximum, when the biggest flares and CMEs are most frequent. SolarRadar&apos;s alerts and the
        CME tracker are how you&apos;d hear about one here first, with NOAA&apos;s watches a day or two ahead.
      </p>
    </Article>
  );
}
