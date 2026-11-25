import { getGrid, getNow } from "@/lib/api";
import { kpThirds } from "@/lib/format";
import { OG_SIZE, ovalPath, renderCard } from "@/lib/og";

// Live share card for the home page, regenerated at most every 5 minutes.
export const revalidate = 300;
export const alt = "SolarRadar: live aurora and space weather conditions";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image() {
  const [now, grid] = await Promise.all([getNow(), getGrid()]);
  const d = now.ok ? now.data : null;
  const kp = d?.kpEstimate.latest?.kp ?? null;
  const storm = kp != null && kp >= 5;
  const cme = d?.cmes.earthDirected.find((c) => c.earthArrival && Date.parse(c.earthArrival) > Date.now());
  const level = !d ? "quiet" : storm ? "storm" : kp != null && kp >= 4 ? "active" : "quiet";
  const levelText = !d
    ? "Live data unavailable"
    : storm
      ? `Geomagnetic storm · Kp ${kpThirds(kp!)}`
      : kp != null && kp >= 4
        ? `Active · Kp ${kpThirds(kp)}`
        : `Quiet · Kp ${kp != null ? kpThirds(kp) : "—"}`;
  const t = d ? new Date(d.generatedAt).toISOString().slice(0, 16).replace("T", " ") : "";
  return renderCard({
    kicker: "Live aurora forecast",
    title: cme ? "A CME is heading for Earth" : "Will you see the northern lights tonight?",
    level,
    levelText,
    stats: d
      ? [
          { label: "Bz", value: d.solarWind.bzGsm != null ? `${d.solarWind.bzGsm.toFixed(1)} nT` : "—" },
          { label: "Solar wind", value: d.solarWind.speed != null ? `${Math.round(d.solarWind.speed)} km/s` : "—" },
          { label: "Aurora power", value: d.hemiPower.north != null ? `${Math.round(d.hemiPower.north)} GW` : "—" },
        ]
      : [],
    footer: d ? `NOAA SWPC & NASA data · ${t} UTC · allinoneradar.com` : "allinoneradar.com",
    oval: ovalPath(grid.ok ? grid.data : null, 230),
  });
}
