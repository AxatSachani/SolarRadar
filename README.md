# SolarRadar

**Will you see the northern lights tonight, and where should you look?**
SolarRadar reads the Sun, the solar wind and Earth's magnetic field in real time
and answers for *your* sky: the live odds, the best hours in the next three
nights, where the clouds are thinner within a drive, and an alert when it's
happening. Every number is real, timestamped data from NOAA and NASA.

<img src="docs/screenshot.jpg" alt="SolarRadar dashboard for Tromsø: live instrument ticker (Kp, Bz, solar wind, auroral power, Dst, X-ray, protons), a CME arrival banner, a computed sky view looking north, the verdict 'Small chance — watch the northern horizon', and the live polar aurora map" width="900">

Live at **[allinoneradar.com](https://allinoneradar.com)** (once deployed).

## What it does

Five places to go, one tap each (top bar on desktop, tab bar on phones):
**Tonight** · **Live map** · **Plan** · **Space weather** · **Forecast**.

**For aurora watchers**
- **Your sky, right now.** A computed view toward the pole from your location:
  the real Sun and Moon positions, and NOAA's aurora model ray-traced as light
  100–250 km up, at the elevation it would actually appear from where you stand.
- **The verdict, with reasons.** Live odds overhead and on your horizon, how far
  away the nearest aurora is, darkness, the Moon, cloud cover, and the Kp your
  latitude needs.
- **Tonight's call: go / maybe / stay in**, from fixed, tested rules over the
  values on the page, with what to wear (temperature, feels-like, wind).
- **Tonight, hour by hour:** darkness, NOAA's Kp for that block, cloud and
  temperature for every hour until dawn, with the best hour marked.
- **Where to look:** a compass toward the nearest modeled aurora (or the
  magnetic pole), which turns with your phone and says when it's below your
  horizon.
- **The next 3 nights** — darkness × NOAA's 3-hour Kp forecast × clouds ×
  moonlight, best window picked — and **the best nights in the next 4 weeks**
  for trip planning (NOAA's 27-day outlook × your darkness and moonlight).
- **Clearer skies within a drive.** Cloud forecasts for 13 points up to ~250 km
  away; if one is much clearer, it tells you which way to head.
- **Alerts** for up to 5 places: web push, checked every 5 minutes against the
  live model, only when that sky is dark — plus an advance notice when NOAA
  issues a storm watch strong enough to reach you.
- **Watch mode** for waiting outside: screen stays on, red light, and a soft
  chime when the forecast for your spot improves.
- **Data you can watch and play with:** the solar wind streams from L1 to
  Earth at its measured speed and density with the live field direction;
  drag or sweep "what if Kp were…?" on the map to see how far aurora could
  reach; live numbers ease to each new reading with ▲/▼.
- **"I see aurora":** tap to report what you see (four simple choices);
  everyone sees reports near them on the hero, the map and `/now`, clearly
  marked unverified and never mixed into the forecast.
- **Share what you see:** live cards for your place, tonight's nights, space
  weather, a CME countdown and "where the aurora is right now", as a story,
  square or link image, sent straight to WhatsApp, Instagram and friends.
- **Built for one hand, outdoors:** on phones the answer comes first and the
  sections sit in a bottom tab bar.
- **Works with weak signal:** the last real data stays available offline, always
  shown with its age. **Night-vision mode** keeps your eyes dark-adapted.
- **Where it's happening now**, a daily plain-language briefing, camera
  settings for tonight, pages for 122 places with live share images, and an
  embeddable widget for tour operators and hotels.
- **Storm Live:** when a storm is measured or coming, Tonight opens with the CME
  arrival countdown (±10 h), Bz, solar wind, Kp bars, how far from the pole the
  aurora reaches, visitor reports, and **how big this storm is** — Dst beside
  famous storms and "strongest since …" from the Kp record back to 1932.
- **Smarter alerts:** optional "clear skies only", quiet hours, and an evening
  heads-up with tonight's best window.
- **Your place, always named:** the place every panel answers for sits beside
  the search box ("Ahmedabad · Gujarat, India · 23°N 73°E"), with one tap back
  to your own location — named on your device, never looked up online.

**For space-weather enthusiasts**
- **Sun → Earth, link by link:** flares and active regions, the solar wind at L1
  and **what's already on its way** (time-shifted to Earth arrival), IMF clock
  angle, Newell coupling, Dst, hemispheric power — each with a plain reading.
- **Aurora map** (polar or a **3-D globe**, drag to rotate) with the view line
  and a **replay** of recorded model runs.
- **The Sun:** SDO imagery in four wavelengths, 48-hour movies, NOAA regions
  overlaid on the disk (checked against the live sunspots), flare log.
- **CMEs:** NASA DONKI events, WSA-Enlil modeled Earth arrival with a countdown,
  and the Enlil animation.
- **Forecast honesty:** NOAA's R/S/G levels with plain impacts, the forecasters'
  discussion, and **how accurate NOAA's Kp forecast has been** — predictions
  we record and later compare with what was observed.
- **Verify us:** `/status` lists every feed's age and source with links to
  NOAA's own pages; interactive 1-minute charts with CSV export.

## What's real

Everything. SolarRadar never shows an estimated, interpolated or placeholder
value in place of a measurement:

- Every number carries the timestamp of the measurement it came from.
- If a source is late, the page says "out of date" with the reading's age; if
  it's down, the value is blank and the page says "unavailable".
- Models (OVATION, WSA-Enlil, the Kp forecast) are labeled as models; the
  "Kp needed" figure is labeled as a rule of thumb.
- Derived values (coupling, pressure, arrival time, sky geometry) are standard
  formulas applied to measurements, documented in [DECISIONS.md](DECISIONS.md)
  and tested against real payloads.

Data: NOAA Space Weather Prediction Center · NASA SDO · NASA CCMC DONKI ·
GFZ Potsdam (Kp since 1932) · Open-Meteo (clouds, place search) · GeoNames
(place names) · Natural Earth (coastlines). SolarRadar is
independent and not endorsed by any of them. Details in [SOURCES.md](SOURCES.md).

## Privacy

Your location is rounded to the nearest whole degree (~100 km) **on your
device** before it's sent anywhere, and "use my location" is named on your device
from a place list we host ourselves. No accounts, cookies, ads or analytics; fonts
self-hosted. Push alerts store only the push address, the rounded place, your
threshold and the alert options you chose. See [/privacy](web/app/privacy/page.tsx).

## Run it locally

Needs Go 1.27+ and Node 22.6+ (`brew install go node`). `make dev` checks both, and the ports, before starting.

```sh
make dev          # API on :8080, site on http://localhost:3003 (WEB_PORT=xxxx to change)
make test         # Go vet + tests, TypeScript typecheck + tests
```

The API is useful on its own:

```sh
curl localhost:8080/v1/now                              # everything, with timestamps
curl "localhost:8080/v1/aurora/point?lat=65&lon=-148"   # verdict + local sky
curl "localhost:8080/v1/aurora/outlook?lat=56&lon=-3"   # 3-night planner
curl localhost:8080/v1/health                           # every feed's freshness
```

`make check-html` (with `make dev` running) checks every page for invalid
HTML nesting and duplicate ids: things the build can't see and React only
reports in the browser.

## Deploy (single small VPS)

```sh
cp .env.example .env                    # set SITE_DOMAIN; optional NASA_API_KEY, VAPID_SUBJECT
docker compose up -d --build
```

Upgrading an older deployment whose data volume was created root-owned? Fix it
once: `docker run --rm -v solarradar_ingest-data:/data alpine chown -R 65532:65532 /data`.

Caddy terminates TLS and sends `/api/*` straight to the Go service, everything
else to Next.js. Put Cloudflare in front for storm-night spikes (see
[docs/storm-mode.md](docs/storm-mode.md)). Back up the data volume: it holds the
push signing key. Point an uptime monitor at `https://<domain>/api/healthz`.
Behind Cloudflare set `TRUST_PROXY=cloudflare` **and** firewall the origin to
Cloudflare's IP ranges (see docs/storm-mode.md); otherwise keep `TRUST_PROXY=1`.

Serving from your own machine through a tunnel? Use a production build so share
previews carry your public address: `make web-prod SITE_URL=https://your.tunnel.host`.

## How it's built

```
NOAA SWPC · NASA SDO · NASA DONKI ──► Go ingest: one poll per feed per cadence,
                                      validate, normalize, track health, persist
Open-Meteo (on demand, cached per 1° cell, budgeted) ──┐
                                                       ▼
                       Go JSON API + push notifier ◄── Caddy /api/* ◄── CDN ◄── browsers
                                                       Next.js (SSR/ISR, OG images) ◄─┘
```

- **Go** (standard library only) for the always-on ingest, API and Web Push
  (RFC 8291/8292 implemented with stdlib crypto). **Next.js** for crawlable
  pages and server-drawn share images. Six web runtime dependencies in total
  (Next.js, React, three self-hosted font packages).
- Upstream load is independent of traffic: scheduled feeds are fetched once per
  cadence; per-location forecasts are cached, coalesced, rate- and budget-limited.
- Every parser is tested against real payloads in `ingest/internal/parse/testdata/`;
  TypeScript ports of Go math are pinned to golden values printed by the Go code.

[SPEC.md](SPEC.md) has the API contract and slice plan. [CLAUDE.md](CLAUDE.md)
holds the project rules that every change, human or AI-assisted, follows.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
(how changes get in, checks, style), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md),
and report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
All changes reach `main` through a reviewed pull request merged by the maintainer.

## License

Apache-2.0. See [LICENSE](LICENSE).
