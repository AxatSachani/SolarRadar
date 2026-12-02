import type { Metadata } from "next";
import { Article, LiveBox } from "@/components/Article";
import { getNow } from "@/lib/api";
import { formatUTC } from "@/lib/format";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "How the aurora forecast works: OVATION, Kp and your sky | SolarRadar",
  description: "From NOAA's OVATION Prime model to a verdict for your location: the data, the rules and the limits behind SolarRadar's aurora forecast.",
  alternates: { canonical: "/learn/aurora-forecast" },
};

export default async function HowPage() {
  const now = await getNow();
  const n = now.ok ? now.data : null;
  return (
    <Article slug="aurora-forecast" kicker="Learn · method">
      <p>SolarRadar answers two different questions with two different tools, and keeps them apart.</p>
      <h2>Right now: NOAA OVATION Prime</h2>
      <p>
        OVATION Prime is NOAA&apos;s empirical aurora model. Driven by the solar wind measured at L1, it gives the probability of aurora overhead in every 1° ×
        1° cell of the globe for the next 30–90 minutes, updated every 5 minutes. SolarRadar turns it into a verdict for your cell: the chance overhead, the
        highest chance within about 550 km toward the pole (aurora that high up can be seen low on the horizon from that far), and whether the Sun is low enough
        for a dark sky.
      </p>
      <LiveBox>
        <p>
          The aurora model is {n?.aurora.status === "fresh" ? "up to date" : n?.aurora.status === "stale" ? "out of date" : "unavailable"}
          {n?.aurora.dataTime && `, latest run ${formatUTC(n.aurora.dataTime)}`}. Modeled northern auroral power:{" "}
          <strong>{n?.hemiPower.north != null ? `${Math.round(n.hemiPower.north)} GW` : "—"}</strong>.
        </p>
      </LiveBox>
      <h2>The next three nights: the Kp forecast</h2>
      <p>
        Beyond about an hour, nobody can forecast aurora cell by cell. SolarRadar combines NOAA&apos;s 3-hour Kp forecast with three things it can compute
        exactly for your place: when the sky is truly dark (Sun more than 12° below the horizon), where the Moon is and how bright it is, and the Kp your
        magnetic latitude typically needs. Cloud forecasts come from Open-Meteo.
      </p>
      <h2>What we never do</h2>
      <p>
        We never fill a gap with a guess. If a feed is late, the page says so with the reading&apos;s age; if it is down, the value is blank. Every number
        carries its timestamp, and modeled values are labeled as models.
      </p>
    </Article>
  );
}
