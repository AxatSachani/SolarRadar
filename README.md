# SolarRadar

**Can you see the aurora tonight?** A live, open-source answer for your location,
built on NOAA's aurora model, with the real-time space weather behind it:
solar wind, Kp index, solar flares, and NASA's latest images of the Sun.

<img src="docs/screenshot.jpg" alt="SolarRadar on a phone: a night sky looking north with a faint aurora glow, and the verdict 'Small chance — watch the northern horizon' for Tromsø" width="300">

Live at **[allinoneradar.com](https://allinoneradar.com)** (once deployed).

## What's real

Everything. SolarRadar never shows an estimated, interpolated or placeholder
value in place of a measurement:

- Every number carries the timestamp of the measurement it came from.
- If a source is late, the page says "out of date" with the reading's age; if
  it's down, the value is blank and the page says "unavailable".
- Forecasts (NOAA's Kp forecast, the OVATION aurora model) are labeled as
  forecasts, and the aurora verdict as modeled, never promised.
- Solar wind data comes only from the spacecraft NOAA currently marks as
  operational (NOAA's feed mixes three).

Data: NOAA Space Weather Prediction Center. Images: NASA/SDO and the AIA, EVE,
and HMI science teams. SolarRadar is independent and not endorsed by either.
Details in [SOURCES.md](SOURCES.md).

## Night-vision mode

One tap turns the whole page red on black, the way aurora chasers use red
headlamps, so checking the forecast doesn't ruin your dark-adapted eyes.

## Privacy

Your location is rounded to the nearest whole degree (~100 km) **on your
device** before it's sent anywhere. No accounts, no ads, no third-party
trackers, fonts self-hosted. See [/privacy](web/app/privacy/page.tsx).

## Run it locally

Needs Go 1.22+ and Node 20.9+.

```sh
make dev          # API on :8080, site on http://localhost:3000
make test         # Go + TypeScript tests
```

Or run each side yourself:

```sh
cd ingest && go run ./cmd/solarradar            # polls NOAA/NASA, serves /v1/*
cd web && npm install && npm run dev            # proxies /api/v1/* to :8080
```

The API is useful on its own: `curl localhost:8080/v1/now`,
`curl "localhost:8080/v1/aurora/point?lat=65&lon=-148"`, and
`curl localhost:8080/v1/health` shows every feed's freshness.

## Deploy (single small VPS)

```sh
cp .env.example .env                    # set SITE_DOMAIN
docker compose up -d --build
```

Caddy terminates TLS (automatic certificates) and sends `/api/*` straight to the
Go service, everything else to Next.js. Put Cloudflare in front for storm-night
traffic spikes. Point an uptime monitor at `https://<domain>/api/healthz`.

## How it's built

```
NOAA SWPC / NASA SDO ──► Go ingest (polls once per feed, validates, tracks health)
                              │ last-good payloads persisted to disk
                              ▼
                         Go JSON API ◄── Caddy /api/* ◄── CDN ◄── browsers
                                          Next.js (SSR) ◄─┘
```

- **Go** for the always-on ingest/API daemon: one small binary, low memory, handles
  cache misses during storms cheaply. **Next.js** for server-rendered, crawlable
  pages. Reasoning in [DECISIONS.md](DECISIONS.md).
- Upstream load is independent of traffic: each feed is fetched once per cadence
  with conditional requests, however many people are watching.
- Parsers are tested against real NOAA payloads, including a truncated one
  captured mid-write. See `ingest/internal/parse/testdata/`.

[SPEC.md](SPEC.md) has the API contract and roadmap. [CLAUDE.md](CLAUDE.md) holds
the project rules that every change, human or AI-assisted, follows.

## License

Apache-2.0. See [LICENSE](LICENSE) and [CONTRIBUTING.md](CONTRIBUTING.md).
