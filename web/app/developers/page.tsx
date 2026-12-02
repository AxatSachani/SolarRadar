import { CopySnippet } from "@/components/CopySnippet";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "Developers: the SolarRadar API | SolarRadar",
  description: "Free JSON API for normalized, timestamped space weather and aurora data from NOAA and NASA, cached so upstream providers aren't hammered.",
  alternates: { canonical: "/developers" },
};

const ENDPOINTS: [string, string, string][] = [
  [
    "/api/v1/now",
    "30 s",
    "Everything at a glance: Kp (observed, 1-min estimate, 24 h max forecast), solar wind + derived drivers (clock angle, Newell coupling, pressure, arrival time, southward run), X-ray, protons, Dst, auroral power, F10.7, NOAA scales, CMEs, alerts, Sun image URLs.",
  ],
  [
    "/api/v1/aurora/point?lat=&lon=",
    "60 s",
    "Verdict for one 1° cell (OVATION overhead + poleward horizon + sky darkness) and the local sky: magnetic latitude, Kp needed, Sun/Moon position, next dark window.",
  ],
  ["/api/v1/aurora/outlook?lat=&lon=", "60 s", "Three nights: dark window, Moon, NOAA 3-hour Kp bins vs Kp needed, best window, cloud cover."],
  ["/api/v1/aurora/month?lat=&lon=", "30 min", "Each remaining day of NOAA's 27-day outlook vs the place's darkness and moonlight."],
  ["/api/v1/aurora/grid", "60 s", "Full OVATION grid (65,160 cells, base64 bytes, index = lon·181 + lat+90)."],
  ["/api/v1/aurora/history?hours=", "2 min", "OVATION runs recorded by SolarRadar (compact cells ≥ 5%)."],
  ["/api/v1/sky/nearby?lat=&lon=", "60 s", "Cloud cover at 13 points around a place with the live verdict at each."],
  ["/api/v1/kp", "60 s", "Observed 3-hour Kp (~7 d), NOAA forecast bins, 1-minute estimates."],
  ["/api/v1/kp/verification?days=", "5 min", "NOAA Kp forecast skill: predictions recorded ~24 h and ~3 h ahead vs observed."],
  ["/api/v1/solarwind?hours=1..24", "60 s", "1-minute plasma + field from the active L1 spacecraft only, with per-minute Newell coupling."],
  ["/api/v1/xray?hours=", "60 s", "GOES long-channel X-ray flux and class."],
  [
    "/api/v1/space/{hemipower,dst,protons,stormprob,outlook27,discussion,cmes,enlil}",
    "1–30 min",
    "Hemispheric power, Kyoto Dst, GOES protons, NOAA storm probabilities, 27-day outlook, forecast discussion, DONKI CMEs, WSA-Enlil frames.",
  ],
  ["/api/v1/sun/{regions,flares,0193.jpg,0193.mp4,…}", "5 min / immutable", "Active regions with flare odds, 7-day flare list, SDO images and 48 h movies."],
  ["/api/v1/health", "no-store", "Every feed's status, data age, cadence, last error and public source URL."],
];

export default function Developers() {
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 48 }}>
        <article className="section article" style={{ paddingTop: 28 }}>
          <div className="label">Open data</div>
          <h1 style={{ fontSize: "var(--step-3)", margin: "8px 0 12px" }}>The SolarRadar API</h1>
          <p style={{ maxWidth: "var(--measure)" }}>
            Every number on this site comes from a small JSON API, open to anyone. It serves normalized, validated data with a timestamp and a{" "}
            <code>status</code> (<code>fresh</code> / <code>stale</code> / <code>down</code>) on every block; missing data is <code>null</code>, never zero or a
            guess. Please use it instead of polling NOAA or NASA directly: responses are cached, so your traffic doesn&apos;t reach them.
          </p>
          <div style={{ margin: "16px 0", maxWidth: "var(--measure)" }}>
            <CopySnippet
              template={`curl {origin}/api/v1/now
curl "{origin}/api/v1/aurora/point?lat=69.6&lon=19"`}
            />
          </div>
          <div className="panel table-scroll" style={{ marginTop: 16 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Endpoint (GET)</th>
                  <th>Cached</th>
                  <th>Returns</th>
                </tr>
              </thead>
              <tbody>
                {ENDPOINTS.map(([e, c, d]) => (
                  <tr key={e}>
                    <td className="mono" style={{ wordBreak: "break-all", minWidth: 220 }}>
                      {e}
                    </td>
                    <td className="mono faint" style={{ whiteSpace: "nowrap" }}>
                      {c}
                    </td>
                    <td className="small muted">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2>Rules of the road</h2>
          <ul style={{ maxWidth: "var(--measure)" }}>
            <li>
              <strong>Attribute the sources</strong>: &quot;Data: NOAA Space Weather Prediction Center&quot;, NASA SDO / CCMC DONKI where used, and Open-Meteo
              (CC BY 4.0) for clouds. The <code>attribution</code> array in <code>/v1/now</code> has the exact lines.
            </li>
            <li>
              <strong>Show timestamps and status.</strong> Every block has <code>dataTime</code> and <code>status</code>; please display them so users never
              mistake old data for live.
            </li>
            <li>
              <strong>Be gentle.</strong> Location endpoints are rate-limited per client and round to whole degrees; poll no faster than the cache times above.
              Browser access from other origins isn&apos;t enabled; call it from your server.
            </li>
            <li>
              <strong>Models are models.</strong> OVATION, WSA-Enlil and the Kp forecast are forecasts; the &quot;Kp needed&quot; figure is a rule of thumb (see{" "}
              <a href="/learn/aurora-forecast">how the forecast works</a>).
            </li>
          </ul>
          <p className="small faint" style={{ marginTop: 16 }}>
            Self-host it: SolarRadar is open source (Apache-2.0). The full contract lives in SPEC.md in the repository.
          </p>
        </article>
      </main>
    </div>
  );
}
