import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Privacy | SolarRadar", alternates: { canonical: "/privacy" } };

// Maintainer: have this reviewed before launch (EU visitors, §9). It describes
// exactly what the code does today; update it whenever that changes.
export default function Privacy() {
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 48 }}>
        <article className="section article" style={{ maxWidth: "var(--measure)", paddingTop: 28, marginInline: "auto" }}>
          <h1 style={{ fontSize: "var(--step-3)", marginBottom: 14 }}>Privacy</h1>
          <p>SolarRadar has no accounts, no ads, no analytics and no third-party trackers.</p>

          <h2>Your location</h2>
          <p>
            If you choose “Use my location”, your browser shares your position with this page. The page rounds it to the nearest
            whole degree of latitude and longitude (about 100 km) on your device, and only that rounded value is ever sent to our
            server, to look up the forecast for that area. We do not store it or log it.
          </p>
          <p>
            Your browser remembers the last place you picked, night-vision mode, whether alerts are on and, if you used &quot;Use my
            location&quot;, that location rounded to whole degrees and its town name (matched on your device against a GeoNames place list we host
            ourselves; your position is never sent anywhere to look it up), in its own local
            storage. You can clear this at any time in your browser settings.
          </p>

          <h2>Place search</h2>
          <p>
            When you type in the search box, the text goes to our server, which looks it up with Open-Meteo&apos;s geocoding service
            and caches the result. Open-Meteo sees our server&apos;s request, not your browser or IP address.
          </p>

          <h2>Aurora alerts (push notifications)</h2>
          <p>
            Only if you turn alerts on, we store: the push address your browser gives us (a URL at your browser maker&apos;s push
            service, such as Google, Mozilla, Apple or Microsoft, plus the keys needed to encrypt messages to it), the chosen place
            rounded to whole degrees, a short place name, your alert threshold, any alert options you chose (clear skies only, quiet
            hours, evening heads-up, and that place&apos;s time zone so those use local time), and when we last alerted you. Messages are
            end-to-end encrypted to your browser. Turning alerts off deletes this record immediately; we also delete it when the
            push service tells us the address no longer exists.
          </p>

          <h2>&quot;I see aurora&quot; reports</h2>
          <p>
            Only if you tap &quot;I see aurora&quot;, we store: the place on screen rounded to whole degrees (an area roughly 100 km
            across), how strong you said it was (one of four fixed choices), the time, and a one-way hash of a random token your
            browser keeps (so the same browser counts once per area). No name, account, text, photo or IP address is stored with it.
            Others see only the number of reports per area, their strength and age, labelled unverified. Reports are deleted after
            24 hours.
          </p>

          <h2>Server logs</h2>
          <p>
            Our server records which pages and data endpoints are requested, for reliability and abuse prevention. It does not
            record your IP address or the location values in your requests.
          </p>

          <h2>Fonts and data</h2>
          <p>
            Fonts are served from our own server. All space-weather data, Sun images and weather forecasts are fetched by our server
            from NOAA, NASA and Open-Meteo; your browser never contacts them through this site.
          </p>
        </article>
      </main>
    </div>
  );
}
