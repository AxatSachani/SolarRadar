import { cmeCard, monthCard, nowCard, placeCard, spaceCard } from "@/lib/cardData";
import { cmeImage, isFormat, monthImage, nowImage, placeImage, spaceImage, type Format } from "@/lib/cards";
import { hostOf, siteOrigin } from "@/lib/site";

// GET /card/{place|month|space|cme|now}?f=og|square|story[&city=slug | &lat=&lon=&label=]
// Live share images. The footer names the host that served the request, so
// a deployment on any domain advertises itself.
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const q = new URL(req.url).searchParams;
  const fq = q.get("f");
  const f: Format = isFormat(fq) ? fq : "og";
  const host = hostOf(siteOrigin(req));
  let res: Response | null = null;
  try {
    const lat = q.has("lat") ? Number(q.get("lat")) : undefined;
    const lon = q.has("lon") ? Number(q.get("lon")) : undefined;
    const label =
      q
        .get("label")
        ?.replace(/[^\p{L}\p{N} ,.'()-]/gu, "")
        .slice(0, 40) ?? null;
    if (kind === "place") {
      const d = await placeCard({ city: q.get("city"), lat, lon, label });
      if (d) res = await placeImage(d, f, host);
    } else if (kind === "month") {
      const d = await monthCard({ city: q.get("city"), lat, lon, label });
      if (d) res = await monthImage(d, f, host);
    } else if (kind === "space") {
      const d = await spaceCard();
      if (d) res = await spaceImage(d, f, host);
    } else if (kind === "cme") {
      const d = await cmeCard();
      if (d) res = await cmeImage(d, f, host);
    } else if (kind === "now") {
      const d = await nowCard();
      if (d) res = await nowImage(d, f, host);
    } else {
      return new Response("unknown card", { status: 404 });
    }
  } catch (e) {
    console.error(`card ${kind}/${f} failed:`, (e as Error)?.message ?? e);
    res = null;
  }
  if (!res) return new Response("Card data unavailable right now", { status: 503, headers: { "Cache-Control": "no-store" } });
  const body = await res.arrayBuffer();
  return new Response(body, {
    headers: {
      "Content-Type": "image/png",
      // Live data: short CDN cache, so storm-night sharing costs ~nothing.
      "Cache-Control": "public, max-age=120, s-maxage=300, stale-while-revalidate=300",
    },
  });
}
