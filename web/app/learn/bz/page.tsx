import type { Metadata } from "next";
import { Article, LiveBox } from "@/components/Article";
import { getNow } from "@/lib/api";
import { fmtDuration, formatUTC } from "@/lib/format";

export const revalidate = 120;
export const metadata: Metadata = {
  title: "What does Bz mean? The aurora's on-switch, explained | SolarRadar",
  description:
    "Bz is the north–south component of the solar wind's magnetic field. When it points south, energy pours into Earth's magnetosphere and aurora brightens.",
  alternates: { canonical: "/learn/bz" },
};

export default async function BzPage() {
  const now = await getNow();
  const n = now.ok ? now.data : null;
  const sw = n?.solarWind;
  const run = n?.drivers.southward;
  return (
    <Article slug="bz" kicker="Learn · solar wind">
      <p>
        The solar wind carries the Sun&apos;s magnetic field with it. <strong>Bz</strong> is the component of that field pointing north or south, measured in
        nanotesla (nT) by spacecraft at the L1 point, 1.5 million km sunward of Earth. It is given in the GSM frame, which is aligned with Earth&apos;s magnetic
        axis.
      </p>
      <LiveBox>
        {sw && sw.bzGsm != null ? (
          <p>
            Bz is{" "}
            <strong>
              {sw.bzGsm > 0 ? "+" : ""}
              {sw.bzGsm.toFixed(1)} nT
            </strong>{" "}
            ({sw.bzGsm < 0 ? "southward" : "northward"}) at {sw.magTime ? formatUTC(sw.magTime) : "—"}, measured by {sw.spacecraft}.{" "}
            {run && run.minutes > 0
              ? `It has pointed south for ${fmtDuration(run.minutes)}, averaging ${run.meanBz} nT.`
              : "It is not pointing south right now."}{" "}
            <a href="/#s-field">See the live chart →</a>
          </p>
        ) : (
          <p>Live Bz is unavailable right now.</p>
        )}
      </LiveBox>
      <h2>Why south matters</h2>
      <p>
        Earth&apos;s field points north at the dayside magnetopause. When the solar wind&apos;s field points south, the two are opposite and can link up
        (magnetic reconnection), opening a door for solar wind energy into the magnetosphere. That energy is stored in the magnetotail and released in
        substorms: the sudden bright, dancing displays. A northward Bz keeps the door mostly closed, however fast the wind.
      </p>
      <h2>What to look for</h2>
      <p>
        <strong>Duration beats depth.</strong> −5 nT held for an hour usually does more than a brief dip to −15. Around −10 nT sustained, with wind above 500
        km/s, mid-latitude aurora becomes likely. SolarRadar shows how long Bz has been south, and the Newell coupling function, which combines speed and field
        direction into one measure of energy input.
      </p>
      <h2>The 30–60 minute warning</h2>
      <p>
        Plasma measured at L1 reaches Earth in roughly 1.5 million km ÷ speed: about an hour at 400 km/s, half an hour at 800 km/s. That is your warning time,
        and SolarRadar shows the estimated arrival for the parcel measured now.
      </p>
    </Article>
  );
}
