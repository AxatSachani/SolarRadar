import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy | SolarRadar" };

// Maintainer: have this reviewed before launch (EU visitors, §9). It describes
// exactly what the code does today; update it whenever that changes.
export default function Privacy() {
  return (
    <main className="page" style={{ maxWidth: "66ch" }}>
      <header className="topbar">
        <a className="wordmark" href="/">
          SolarRadar
        </a>
      </header>
      <h1>Privacy</h1>
      <p>SolarRadar has no accounts, no ads and no third-party trackers.</p>
      <h2>Your location</h2>
      <p>
        If you choose “Use my location”, your browser shares your position with this page. The page rounds it to the
        nearest whole degree of latitude and longitude (about 100 km) on your device, and only that rounded value is ever
        sent to our server, to look up the aurora forecast for that area. We do not store it on our server or log it.
      </p>
      <p>
        Your browser remembers the last place you picked, and whether night-vision mode is on, in its own local storage on
        your device. You can clear this at any time in your browser settings.
      </p>
      <h2>Server logs</h2>
      <p>
        Our server records which pages and data endpoints are requested, for reliability and abuse prevention. It does not
        record your IP address or the location values in your requests.
      </p>
      <h2>Fonts and data</h2>
      <p>
        Fonts are served from our own server. All space-weather data and Sun images are fetched by our server from NOAA and
        NASA; your browser never contacts them through this site.
      </p>
    </main>
  );
}
