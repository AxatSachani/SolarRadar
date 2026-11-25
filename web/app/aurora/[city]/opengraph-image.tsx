import { getGrid, getOutlook, getPoint } from "@/lib/api";
import { citiesBySlug } from "@/lib/cities";
import { kpThirds } from "@/lib/format";
import { OG_SIZE, ovalPath, renderCard, type CardLevel } from "@/lib/og";

export const revalidate = 300;
export const alt = "Live aurora outlook for this place";
export const size = OG_SIZE;
export const contentType = "image/png";

const WORD: Record<string, string> = { likely: "LIKELY now", possible: "POSSIBLE now", low: "LOW chance", unlikely: "Unlikely now", not_now: "Too bright now" };

export default async function Image({ params }: { params: Promise<{ city: string }> }) {
  const c = citiesBySlug.get((await params).city);
  const lat = Math.round(c?.lat ?? 0);
  const lon = Math.round(c?.lon ?? 0);
  const [point, outlook, grid] = await Promise.all([getPoint(lat, lon), getOutlook(lat, lon), getGrid()]);
  const v = point.ok ? point.data.verdict : null;
  const local = point.ok ? point.data.local : null;
  const o = outlook.ok ? outlook.data : null;
  const maxKp = o ? Math.max(0, ...o.nights.map((n) => n.maxKp)) : null;
  return renderCard({
    kicker: `${c?.lat && c.lat < 0 ? "Southern" : "Northern"} lights · ${c?.region ?? ""}`,
    title: `Aurora tonight in ${c?.name ?? "your sky"}`,
    level: (v?.level ?? "unlikely") as CardLevel,
    levelText: v ? WORD[v.level] ?? v.level : "Model unavailable",
    stats: [
      { label: "Kp needed", value: local ? (local.reachable ? kpThirds(local.kpNeeded) : ">9") : "—" },
      { label: "Max Kp, 3 days", value: maxKp != null ? kpThirds(maxKp) : "—" },
      { label: "Moon", value: local ? `${Math.round(local.moon.illumination * 100)}%` : "—" },
    ],
    footer: `NOAA OVATION & Kp forecast · ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · allinoneradar.com`,
    oval: ovalPath(grid.ok ? grid.data : null, 230),
  });
}
