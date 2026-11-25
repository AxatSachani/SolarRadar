import type { Metadata } from "next";
import { Article, LiveBox } from "@/components/Article";
import { getNow } from "@/lib/api";
import { formatUTC, kpLabel, kpThirds } from "@/lib/format";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "What is the Kp index? Aurora levels explained | SolarRadar",
  description: "The Kp index runs from 0 to 9 and measures geomagnetic disturbance. Here is what each level means for how far from the pole the aurora reaches.",
  alternates: { canonical: "/learn/kp-index" },
};

const TABLE: [string, string, string][] = [
  ["0–2", "Quiet", "Aurora stays over the Arctic: northern Norway, Iceland, Alaska, northern Canada."],
  ["3–4", "Unsettled to active", "Visible from southern Iceland, central Scandinavia and the Canada–US border area on dark nights."],
  ["5 (G1)", "Minor storm", "Northern Scotland, southern Scandinavia, the northern US states. Often low on the horizon."],
  ["6 (G2)", "Moderate storm", "Most of Scotland and Ireland, the Baltics, Washington, Minnesota, Michigan; Tasmania in the south."],
  ["7 (G3)", "Strong storm", "England, northern Germany and Poland, much of the northern US; New Zealand's South Island."],
  ["8–9 (G4–G5)", "Severe to extreme", "Rare. In May 2024 (G5) aurora was photographed from southern Europe and the southern US."],
];

export default async function KpPage() {
  const now = await getNow();
  const n = now.ok ? now.data : null;
  const kp = n?.kp.latest;
  const est = n?.kpEstimate.latest;
  return (
    <Article slug="kp-index" kicker="Learn · geomagnetic activity">
      <p>
        <strong>Kp</strong> is a single number, from 0 to 9, that says how disturbed Earth&apos;s magnetic field has been over a
        three-hour window. It is built from magnetometers at mid-latitude observatories around the world. Each station measures the
        largest swing in the horizontal field and converts it to a local 0–9 &quot;K&quot;; Kp is the planetary average.
      </p>
      <LiveBox>
        <p>
          {kp ? (
            <>
              Last observed 3-hour Kp: <strong>{kpThirds(kp.kp)}</strong> ({kpLabel(kp.kp)}), for the 3 hours from {formatUTC(kp.time)}.
            </>
          ) : (
            "Observed Kp is unavailable right now."
          )}{" "}
          {est && (
            <>
              NOAA&apos;s 1-minute estimate: <strong>{kpThirds(est.kp)}</strong> at {formatUTC(est.time)}.
            </>
          )}
        </p>
      </LiveBox>
      <h2>Why it matters for aurora</h2>
      <p>
        When the field is disturbed, the auroral oval (the ring of aurora around each magnetic pole) gets brighter and pushes toward
        the equator. As a rule of thumb its equatorward edge sits near <strong>66.5° − 2° × Kp</strong> of <em>magnetic</em> latitude.
        That is why SolarRadar quotes a &quot;Kp needed&quot; for every place: it is the Kp at which the oval&apos;s edge reaches your
        magnetic latitude.
      </p>
      <div className="table-scroll" style={{ margin: "14px 0" }}>
        <table className="table">
          <thead>
            <tr>
              <th>Kp</th>
              <th>Level</th>
              <th>Where aurora is typically visible</th>
            </tr>
          </thead>
          <tbody>
            {TABLE.map(([k, l, w]) => (
              <tr key={k}>
                <td className="mono">{k}</td>
                <td>{l}</td>
                <td className="muted">{w}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Notation: 4−, 4o, 4+</h2>
      <p>
        Kp comes in thirds. &quot;4−&quot; is 3⅔, &quot;4&quot; (or 4o) is 4, and &quot;4+&quot; is 4⅓. NOAA&apos;s G-scale starts at Kp 5:
        G1 minor, G2 moderate (Kp 6), G3 strong (7), G4 severe (8), G5 extreme (9).
      </p>
      <h2>Its big limitation</h2>
      <p>
        Kp is a three-hour average, published after the window ends. A substorm can light up the sky for 20 minutes and barely move it.
        For &quot;is it happening now?&quot;, watch the live solar wind (especially <a href="/learn/bz">Bz</a>) and NOAA&apos;s OVATION
        model, which SolarRadar uses for its live verdict.
      </p>
    </Article>
  );
}
