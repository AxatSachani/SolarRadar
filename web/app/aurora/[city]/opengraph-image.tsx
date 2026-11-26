import { getGrid, getOutlook, getPoint } from "@/lib/api";
import { citiesBySlug } from "@/lib/cities";
import { fmtClock, kpThirds } from "@/lib/format";
import { decide } from "@/lib/decision";
import { tonightHours } from "@/lib/hourly";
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
  // Same rules as the page (lib/decision + lib/hourly), so card and page agree.
  const nowMs = Date.now();
  const hourMs = Math.floor(nowMs / 3600_000) * 3600_000;
  const cloudNow = o?.clouds?.hours.find((h) => Math.floor(Date.parse(h.time) / 3600_000) * 3600_000 === hourMs)?.total ?? null;
  const best = o ? tonightHours(nowMs, o.nights[0] ?? null, o.clouds?.hours ?? [], lat, lon).find((h) => h.best) ?? null : null;
  const d = o ? decide(v, o.nights[0] ?? null, cloudNow, o.clouds?.hours ?? [], local?.kpNeeded ?? o.kpNeeded ?? null, c?.tz, best) : null;
  const CALL = { go: ["Tonight: GO", "likely"], maybe: ["Tonight: MAYBE", "low"], stay: ["Tonight: stay in", "quiet"] } as const;
  const call = d ? { text: `${CALL[d.call][0]}${d.call !== "stay" && best ? ` · best ${fmtClock(best.time, c?.tz)} local` : ""}`, level: CALL[d.call][1] } : null;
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
    call,
  });
}
