import type { Metadata, Viewport } from "next";
// Self-hosted font: no request to a third-party font CDN (privacy, §9).
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./globals.css";

const SITE = process.env.SITE_URL ?? "https://allinoneradar.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "SolarRadar: can I see the aurora tonight?",
  description:
    "Live aurora outlook for your location, built on NOAA's OVATION model, plus real-time solar wind, Kp index, solar flares and NASA Sun imagery. Every value is timestamped.",
  alternates: { types: { "application/atom+xml": [{ url: "/feed.xml", title: "SolarRadar space weather alerts" }] } },
  openGraph: {
    title: "SolarRadar: can I see the aurora tonight?",
    description: "Live aurora outlook for your location from NOAA data, with real-time space weather.",
    url: SITE,
    siteName: "SolarRadar",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#010306",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // so env(safe-area-inset-*) is real on notched phones (tab bar)
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
