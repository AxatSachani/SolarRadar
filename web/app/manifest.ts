import type { MetadataRoute } from "next";

// Installable web app: needed for push alerts on iPhone (iOS 16.4+ requires
// the site to be added to the Home Screen first).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SolarRadar: aurora & space weather",
    short_name: "SolarRadar",
    description: "Live aurora forecast for your sky, from NOAA and NASA data.",
    start_url: "/",
    display: "standalone",
    background_color: "#05070c",
    theme_color: "#05070c",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
