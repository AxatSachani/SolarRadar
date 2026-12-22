import { getOutlook } from "@/lib/api";
import { kpThirds } from "@/lib/format";
import { ics, type IcsEvent } from "@/lib/ics";
import type { OutlookResponse } from "@/lib/types";

// Subscribable calendar of aurora windows for one place (webcal://…/calendar.ics
// ?lat=&lon=&label=). Calendar apps re-fetch it every few hours, so events
// track NOAA's forecast; UIDs are stable so updates replace, never duplicate.
// Only real forecast windows are listed, each labeled as a forecast.

const INGEST = process.env.INGEST_URL ?? "http://localhost:8080";
import { hostOf, siteOrigin } from "@/lib/site";
const RANK: Record<string, number> = { good: 3, possible: 2, camera: 1 };

type MonthNight = { date: string; maxKp: number; moonIllumination: number; level: string; score: number };

export async function GET(req: Request) {
  const SITE = siteOrigin(req);
  const HOST = hostOf(SITE).replace(/:\d+$/, "");
  const q = new URL(req.url).searchParams;
  const lat = Number(q.get("lat"));
  const lon = Number(q.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return new Response("lat and lon required", { status: 400 });
  }
  const la = Math.round(lat);
  const lo = Math.round(lon);
  const label =
    (q.get("label") ?? "")
      .replace(/[^\p{L}\p{N} ,.'()-]/gu, "")
      .slice(0, 60)
      .trim() || `${la}°, ${lo}°`;
  const min = RANK[q.get("min") ?? "possible"] ?? 2;

  const [out, month] = await Promise.all([
    getOutlook(la, lo),
    fetch(`${INGEST}/v1/aurora/month?lat=${la}&lon=${lo}`, { next: { revalidate: 1800 } })
      .then((r) => (r.ok ? (r.json() as Promise<{ nights: MonthNight[]; kpNeeded: number }>) : null))
      .catch(() => null),
  ]);
  const o: OutlookResponse | null = out.ok ? out.data : null;
  const link = `${SITE}/?lat=${la}&lon=${lo}&label=${encodeURIComponent(label)}`;
  const events: IcsEvent[] = [];

  // 3-night windows: merge consecutive dark bins at or above the threshold.
  for (const n of o?.nights ?? []) {
    let cur: { start: number; end: number; kp: number; kinds: Set<string> } | null = null;
    const flush = () => {
      if (!cur) return;
      const s = Math.max(cur.start, n.darkStart ? Date.parse(n.darkStart) : cur.start);
      const e = Math.min(cur.end, n.darkEnd ? Date.parse(n.darkEnd) : cur.end);
      if (e > s) {
        const level = cur.kp >= o!.kpNeeded + 1 ? "good chance" : cur.kp >= o!.kpNeeded ? "possible" : "camera only";
        const cloud = o!.clouds?.nights[n.date];
        events.push({
          uid: `night-${n.date}-${new Date(s).toISOString().slice(11, 13)}-${la}-${lo}@${HOST}`,
          start: new Date(s),
          end: new Date(e),
          summary: `Aurora ${level} · ${label}`,
          description: [
            `NOAA forecasts Kp up to ${kpThirds(cur.kp)} (${[...cur.kinds].join("/")}); this place needs about Kp ${kpThirds(o!.kpNeeded)} (rule of thumb).`,
            cloud != null ? `Cloud forecast: about ${cloud}% while dark (Open-Meteo).` : "",
            `Moon ${Math.round(n.moonIllumination * 100)}%.`,
            "A forecast, not a promise — check the live view before you go:",
            link,
          ]
            .filter(Boolean)
            .join("\n"),
          url: link,
        });
      }
      cur = null;
    };
    for (const b of n.bins) {
      if ((RANK[b.level] ?? 0) >= min && b.darkMinutes > 0) {
        const bs = Date.parse(b.start);
        const be = Date.parse(b.end);
        if (cur && bs <= cur.end) {
          cur.end = be;
          cur.kp = Math.max(cur.kp, b.kp);
          cur.kinds.add(b.kind);
        } else {
          flush();
          cur = { start: bs, end: be, kp: b.kp, kinds: new Set([b.kind]) };
        }
      } else flush();
    }
    flush();
  }

  // Long range: top 3 nights of NOAA's 27-day outlook beyond the 3-night window.
  const covered = new Set((o?.nights ?? []).map((n) => n.date));
  const top = (month?.nights ?? [])
    .filter((n) => !covered.has(n.date) && (RANK[n.level] ?? 0) >= min && n.score > 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  for (const n of top) {
    const d = new Date(n.date + "T00:00:00Z");
    events.push({
      uid: `month-${n.date}-${la}-${lo}@${HOST}`,
      start: d,
      end: new Date(d.getTime() + 86400_000),
      allDay: true,
      summary: `Aurora outlook (long range) · ${label}`,
      description: `NOAA's 27-day outlook expects up to Kp ${n.maxKp}; Moon ${Math.round(n.moonIllumination * 100)}%. Long-range outlooks are rough hints; this event updates as the date nears.\n${link}`,
      url: link,
    });
  }

  return new Response(ics(`Aurora · ${label} (SolarRadar)`, events, new Date()), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "public, max-age=1800, s-maxage=1800",
      "Content-Disposition": `inline; filename="aurora-${la}-${lo}.ics"`,
    },
  });
}
