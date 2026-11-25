# SolarRadar

**Will you see the northern lights tonight, and where should you look?**
SolarRadar reads the Sun, the solar wind and Earth's magnetic field in real time
and answers for *your* sky: the live odds, the best hours in the next three
nights, where the clouds are thinner within a drive, and an alert when it's
happening. Every number is real, timestamped data from NOAA and NASA.

<img src="docs/screenshot.jpg" alt="SolarRadar dashboard for Tromsø: live instrument ticker (Kp, Bz, solar wind, auroral power, Dst, X-ray, protons), a CME arrival banner, a computed sky view looking north, the verdict 'Small chance — watch the northern horizon', and the live polar aurora map" width="900">

Live at **[allinoneradar.com](https://allinoneradar.com)** (once deployed).

## What it does

**For aurora watchers**
- **Your sky, right now.** A computed view toward the pole from your location:
  the real Sun and Moon positions, and NOAA's aurora model projected as light
  100–250 km up, at the elevation it would actually appear from where you stand.
- **The verdict, with reasons.** Live odds overhead and on your horizon, whether
  it's dark enough, the Moon, cloud cover, and the Kp your latitude needs.
- **The next 3 nights.** Timelines of darkness × NOAA's 3-hour Kp forecast ×
  clouds × moonlight, with the best window picked out.
- **Clearer skies within a drive.** Cloud forecasts for 13 points up to ~250 km
  away; if one is much clearer, it tells you which way to head.
- **Alerts.** "Tell me when aurora may be visible here": web push, checked every
  5 minutes against the live model, only when your sky is dark.
- **Where it's happening now.** Every major aurora destination, ranked live.
- **Camera settings** for tonight's conditions, **night-vision mode** (red on
  black, keeps your eyes dark-adapted), and pages for 119 places
  (`/aurora/tromso`, `/aurora/edinburgh` …) with live share images.

**For space-weather enthusiasts**
- **Sun → Earth, link by link:** X-ray flares and active regions, the solar wind
  at L1 with its arrival time at Earth, the IMF clock angle, Newell coupling,
  Dst, hemispheric auroral power — each with a plain-language reading.
- **The Sun:** SDO imagery in four wavelengths, 48-hour movies, NOAA's numbered
  regions overlaid on the disk (checked against the live sunspots), flare log.
- **CMEs:** NASA DONKI events, WSA-Enlil modeled Earth arrival with a countdown,
  and the Enlil model animation.
- **Instruments:** interactive 1-minute solar wind, field and coupling charts;
  Kp, Dst, auroral power, proton flux; a replay of the aurora oval from model
  runs we record; NOAA's forecasters' discussion and 27-day outlook.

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
Open-Meteo (clouds, place search) · Natural Earth (coastlines). SolarRadar is
independent and not endorsed by any of them. Details in [SOURCES.md](SOURCES.md).

## Privacy

Your location is rounded to the nearest whole degree (~100 km) **on your
device** before it's sent anywhere. No accounts, no ads, no analytics, fonts
self-hosted. Push alerts store only the push address, the rounded place and your
threshold. See [/privacy](web/app/privacy/page.tsx).

## Run it locally

Needs Go 1.22+ and Node 22.6+ (`brew install go node`). `make dev` checks both, and the ports, before starting.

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

## Deploy (single small VPS)

```sh
cp .env.example .env                    # set SITE_DOMAIN; optional NASA_API_KEY
docker compose up -d --build
```

Upgrading an older deployment whose data volume was created root-owned? Fix it
once: `docker run --rm -v solarradar_ingest-data:/data alpine chown -R 65532:65532 /data`.

Caddy terminates TLS and sends `/api/*` straight to the Go service, everything
else to Next.js. Put Cloudflare in front for storm-night spikes (see
[docs/storm-mode.md](docs/storm-mode.md)). Back up the data volume: it holds the
push signing key. Point an uptime monitor at `https://<domain>/api/healthz`.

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
  pages and server-drawn share images. Four web runtime dependencies in total.
- Upstream load is independent of traffic: scheduled feeds are fetched once per
  cadence; per-location forecasts are cached, coalesced, rate- and budget-limited.
- Every parser is tested against real payloads in `ingest/internal/parse/testdata/`;
  TypeScript ports of Go math are pinned to golden values printed by the Go code.

[SPEC.md](SPEC.md) has the API contract and slice plan. [CLAUDE.md](CLAUDE.md)
holds the project rules that every change, human or AI-assisted, follows.

## License

Apache-2.0. See [LICENSE](LICENSE) and [CONTRIBUTING.md](CONTRIBUTING.md).
