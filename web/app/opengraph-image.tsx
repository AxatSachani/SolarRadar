import { spaceCard } from "@/lib/cardData";
import { spaceImage } from "@/lib/cards";
import { OG_SIZE, renderCard } from "@/lib/og";
import { hostOf, siteOrigin } from "@/lib/site";

// Home link preview = the live "space weather now" card (lib/cards), the same
// image the share sheet sends. Regenerated at most every 5 minutes.
export const revalidate = 300;
export const alt = "SolarRadar: live aurora and space weather conditions";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image() {
  const d = await spaceCard();
  if (d) return spaceImage(d, "og", hostOf(siteOrigin()));
  return renderCard({
    kicker: "Live aurora forecast",
    title: "Will you see the aurora tonight?",
    level: "quiet",
    levelText: "Live data unavailable",
    stats: [],
    footer: "NOAA SWPC & NASA data",
    oval: null,
  });
}
