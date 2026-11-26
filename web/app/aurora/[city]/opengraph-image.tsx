import { placeCard } from "@/lib/cardData";
import { placeImage } from "@/lib/cards";
import { OG_SIZE, renderCard } from "@/lib/og";
import { hostOf, siteOrigin } from "@/lib/site";

// The city link preview is the same live place card as the share sheet's
// "Wide" format (lib/cards), so a pasted link and a shared image agree.
export const revalidate = 300;
export const alt = "Live aurora outlook for this place";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ city: string }> }) {
  const d = await placeCard({ city: (await params).city });
  if (d) return placeImage(d, "og", hostOf(siteOrigin()));
  return renderCard({
    kicker: "Aurora forecast",
    title: "Live aurora outlook",
    level: "unlikely",
    levelText: "Data unavailable",
    stats: [],
    footer: "NOAA OVATION & Kp forecast",
    oval: null,
  });
}
