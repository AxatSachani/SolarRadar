import type { Metadata } from "next";
import { Article, LiveBox } from "@/components/Article";
import { getNow } from "@/lib/api";
import { formatUTC } from "@/lib/format";

export const revalidate = 600;
export const metadata: Metadata = {
  title: "Why the aurora forecast was wrong (and how to read it next time) | SolarRadar",
  description: "CME arrival errors, northward Bz, substorm timing, clouds and moonlight: why promising aurora nights fizzle, and how to hedge.",
  alternates: { canonical: "/learn/forecast-wrong" },
};

export default async function WrongPage() {
  const now = await getNow();
  const cme = now.ok ? now.data.cmes.earthDirected.find((c) => c.earthArrival && Date.parse(c.earthArrival) > Date.now()) : undefined;
  return (
    <Article slug="forecast-wrong" kicker="Learn · uncertainty">
      <p>Aurora forecasts are honest about one thing: they are probabilities. These are the usual reasons a night disappoints, or surprises.</p>
      <h2>1. The CME arrived early, late, or not at all</h2>
      <p>
        CME arrival times come from models such as WSA-Enlil, with typical errors of about ±10 hours. A storm forecast for midnight can
        land at noon, when your sky is bright. Glancing blows can miss altogether.
      </p>
      {cme && (
        <LiveBox>
          <p>
            Right now a CME is modeled to arrive <strong>{formatUTC(cme.earthArrival!)}</strong>. Treat that as the middle of a window of
            roughly a day.
          </p>
        </LiveBox>
      )}
      <h2>2. It arrived, but Bz pointed north</h2>
      <p>
        A CME&apos;s magnetic orientation is unknown until it passes L1, 30–60 minutes before Earth. A northward field can make even a
        fast CME a non-event. <a href="/learn/bz">More on Bz</a>.
      </p>
      <h2>3. The storm happened between your looks</h2>
      <p>
        Substorms brighten in minutes and fade within an hour. The 3-hour Kp can read 6 because of one 40-minute burst. Staying out
        longer catches more than going out on the &quot;best&quot; 3-hour bin.
      </p>
      <h2>4. Clouds, the Moon, and light pollution</h2>
      <p>
        Most failed nights are weather. A bright Moon hides faint aurora, and city light hides even more: drive 30 minutes away from it
        and give your eyes 15 minutes to adapt.
      </p>
      <h2>5. The Kp rule of thumb is a rule of thumb</h2>
      <p>
        The &quot;Kp needed&quot; for a place assumes a typical oval shape. Real ovals bulge and shift, especially around local
        midnight. Treat it as ±1 Kp. A phone camera on night mode often records aurora that eyes can&apos;t see at the edge.
      </p>
    </Article>
  );
}
