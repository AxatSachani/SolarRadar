import type { Alert, CME } from "@/lib/types";

// Atom feed of space-weather events: NOAA watches/warnings/alerts (verbatim
// titles, full messages) and WSA-Enlil modeled CME Earth arrivals. Built from
// our API; cached so feed readers never reach NOAA.

const INGEST = process.env.INGEST_URL ?? "http://localhost:8080";
import { hostOf, siteOrigin } from "@/lib/site";

const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function get<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${INGEST}${path}`, { next: { revalidate: 300 } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const SITE = siteOrigin(req);
  const TAG = hostOf(SITE).replace(/:\d+$/, ""); // tag: URIs need a bare host name
  const [alerts, cmes] = await Promise.all([get<{ items: Alert[] }>("/v1/alerts"), get<{ items: CME[] }>("/v1/space/cmes")]);
  type Entry = { id: string; title: string; updated: string; summary: string; link: string };
  const entries: Entry[] = [];
  for (const a of alerts?.items ?? []) {
    if (a.kind === "SUMMARY" && !/geomagnetic|radio|proton|electron|flux/i.test(a.title)) continue;
    entries.push({
      id: `tag:${TAG},2026:noaa:${a.id}:${a.issued}`,
      title: a.title || `${a.kind} (${a.id})`,
      updated: a.issued,
      summary: a.message,
      link: `${SITE}/#s-forecast`,
    });
  }
  for (const c of cmes?.items ?? []) {
    if (!c.earthArrival) continue;
    entries.push({
      id: `tag:${TAG},2026:cme:${c.id}`,
      title: `CME modeled to reach Earth ${new Date(c.earthArrival).toUTCString().slice(0, 22)} UTC${c.earthGlancing ? " (glancing)" : ""}`,
      updated: c.start,
      summary: `NASA DONKI / WSA-Enlil: CME launched ${c.start}${c.speed ? ` at ${Math.round(c.speed)} km/s` : ""}; modeled shock arrival ${c.earthArrival} (typical error ±10 h)${c.kpRange?.length ? `; model Kp estimate ${Math.min(...c.kpRange)}–${Math.max(...c.kpRange)}` : ""}. ${c.link}`,
      link: `${SITE}/#s-cme`,
    });
  }
  entries.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  const updated = entries[0]?.updated ?? new Date().toISOString();
  const body = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>SolarRadar — space weather alerts</title>
  <subtitle>NOAA SWPC watches, warnings and alerts, and modeled CME arrivals. Data: NOAA Space Weather Prediction Center; NASA CCMC DONKI.</subtitle>
  <link href="${SITE}/feed.xml" rel="self"/>
  <link href="${SITE}/"/>
  <id>${SITE}/feed.xml</id>
  <updated>${new Date(updated).toISOString()}</updated>
${entries
  .slice(0, 40)
  .map(
    (e) => `  <entry>
    <id>${x(e.id)}</id>
    <title>${x(e.title)}</title>
    <updated>${new Date(e.updated).toISOString()}</updated>
    <link href="${x(e.link)}"/>
    <content type="text">${x(e.summary)}</content>
  </entry>`,
  )
  .join("\n")}
</feed>
`;
  return new Response(body, { headers: { "Content-Type": "application/atom+xml; charset=utf-8", "Cache-Control": "public, max-age=300, s-maxage=300" } });
}
