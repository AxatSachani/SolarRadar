import type { MetadataRoute } from "next";
import { CITIES } from "@/lib/cities";
import { LESSONS } from "@/lib/lessons";

const SITE = process.env.SITE_URL ?? "https://allinoneradar.com";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: SITE, lastModified: now, changeFrequency: "always", priority: 1 },
    { url: `${SITE}/aurora`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE}/now`, lastModified: now, changeFrequency: "always", priority: 0.9 },
    ...CITIES.map((c) => ({ url: `${SITE}/aurora/${c.slug}`, lastModified: now, changeFrequency: "hourly" as const, priority: 0.8 })),
    { url: `${SITE}/learn`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    ...LESSONS.map((l) => ({ url: `${SITE}/learn/${l.slug}`, lastModified: now, changeFrequency: "daily" as const, priority: 0.6 })),
    { url: `${SITE}/developers`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE}/status`, lastModified: now, changeFrequency: "always", priority: 0.3 },
    { url: `${SITE}/privacy`, changeFrequency: "yearly", priority: 0.1 },
  ];
}
