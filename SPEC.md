# SPEC.md — data model, API contract, slice plan

Read with `CLAUDE.md` (rules), `SOURCES.md` (upstream feeds), `DECISIONS.md` (why).

## Repo map

```
ingest/                         Go service: ingest workers + read-only JSON API
  cmd/solarradar/main.go        entrypoint, env config, graceful shutdown
  internal/parse/               pure parsers: upstream bytes -> normalized types
    testdata/                   REAL upstream payloads (fixtures) — parser tests run on these
  internal/feeds/               registry (URLs, cadences), runner (polling, backoff), health
  internal/store/               atomic persistence of last-good raw payloads
  internal/aurora/              sun position + aurora verdict heuristic
  internal/api/                 HTTP handlers, caching headers, rate limit, security headers
web/                            Next.js app (TypeScript)
  app/page.tsx                  server-rendered home, real data on first paint
  components/Dashboard.tsx      client: polling, location, night-vision mode
  components/HorizonSky.tsx     hero: sky illustration driven by the verdict
  components/AuroraMap.tsx      live polar aurora map (canvas), tap-to-check
  lib/auroraMap.ts              map math: grid decode, verdict port, view line, sun, projection
  public/geo/land-110m.v1.json  vendored Natural Earth land (scripts/build-land.mjs)
  lib/types.ts                  MIRROR of the Go API types — keep in sync
deploy/Caddyfile                TLS + routing: /api/* -> Go, everything else -> Next
docker-compose.yml              single-VPS production deploy
```

## Feed health model

Every feed is `fresh`, `stale` or `down` (`ingest/internal/feeds/state.go`):

- **age** = now − the data's own newest timestamp (for non-time-indexed feeds such
  as alerts: now − last successful poll).
- `down`: never had valid data, OR age > staleAfter AND ≥ 3 consecutive failed polls.
- `stale`: age > staleAfter.
- `fresh`: otherwise.

A failed poll never discards the last good value; it is served with its true
timestamp and the UI shows the status in words.

## API (all GET, all JSON unless noted)

Every block carries `status`, `dataTime`, `ageSeconds` so the UI can always
say "as of …". Missing data is `null` — never zero, never a guess.

| Endpoint | Cache | Returns |
|---|---|---|
| `/healthz` | no-store | `ok` (process alive) |
| `/v1/health` | no-store | every feed's health incl. last error, rejected-row count |
| `/v1/now` | 30 s | snapshot: Kp (observed 3 h, 1-min estimate, 24 h outlook), solar wind (speed, density, Bt, Bz, spacecraft), X-ray class + latest flare, NOAA scales, latest 5 alerts, `aurora` (OVATION feed health only), Sun image URLs, attribution |
| `/v1/kp` | 60 s | `observed` (3 h, ~7 d), `forecast` (observed/estimated/predicted), `estimated` (1-min, 6 h) |
| `/v1/solarwind?hours=1..24` | 60 s | per-minute rows merged plasma+mag from the ACTIVE spacecraft only |
| `/v1/xray?hours=1..24` | 60 s | GOES long-channel flux with class per minute |
| `/v1/alerts` | 5 min | up to 30 NOAA messages, newest first |
| `/v1/aurora/point?lat=&lon=` | 60 s | verdict for the 1° cell; rate-limited per client; lon accepts −180..360 |
| `/v1/aurora/grid` | 60 s | full OVATION grid, base64 bytes, layout `lon*181 + (lat+90)`; drawn by the aurora map |
| `/v1/sun/{0193,0171,0304,HMIIC}.jpg` | immutable when `?t=` matches | cached SDO JPEG, `X-Data-Time` header |

Behind Caddy these are served at `/api/...` (e.g. `/api/v1/now`).

## Aurora verdict (DECISIONS D-005) — `ingest/internal/aurora`

Inputs: OVATION grid, location rounded to 1°, current time.

1. `overhead` = probability in the location's cell.
2. `horizon` = max probability within 5° latitude **poleward** (≈555 km) and ±2°
   longitude. Equatorward activity is ignored (you can't see it on your poleward horizon).
3. Activity:
   | Condition | Activity | Where |
   |---|---|---|
   | overhead ≥ 50 | likely | overhead |
   | overhead ≥ 20 | possible | overhead |
   | horizon ≥ 30 | possible | horizon |
   | horizon ≥ 10 | low | horizon |
   | overhead ≥ 5 | low | overhead |
   | else | unlikely | none |
4. Sky from computed sun elevation: `dark` < −12°, `twilight` −12°..−6°, `bright` ≥ −6°.
5. Final level: `bright` + any activity → `not_now` ("too bright"); `twilight` + `low` → `unlikely`.

The aurora map's color bands and dashed **view line** use these same thresholds
(view line = most equatorward latitude per longitude where activity ≥ `low`);
`web/lib/auroraMap.ts` ports steps 1–3 and is tested against Go golden values.

Thresholds are initial values. Recalibrate only with evidence (verified sightings
vs. verdicts) and log the change in DECISIONS.md.

## Slice plan

| # | Slice | Status |
|---|---|---|
| 0 | Inspect real feeds, fixtures, SOURCES/DECISIONS/SPEC | ✅ 2026-11-25 |
| 1 | Ingest service: all feeds, health, persistence, API | ✅ 2026-11-25 |
| 2 | Dashboard: verdict hero, readouts, Kp + wind charts, Sun, alerts, night-vision mode | ✅ 2026-11-25 |
| 3 | **OG share images** per page (`/opengraph-image` with the live verdict) | next |
| 4 | **City pages** `/aurora/[city]` (static params from a vetted city list, ISR) + sitemap.xml + robots.txt | |
| 5 | **Web Push alerts**: subscription endpoint (rate-limited), SQLite store (D-002 trigger), threshold-crossing sender | |
| 6 | Explainer pages: Kp, Bz, OVATION, "why the forecast was wrong" | |
| 7 | Aurora map from `/v1/aurora/grid` (canvas, Natural Earth coastlines, no map token) — D-011 | ✅ 2026-11-26 |
| 8 | Storm mode: high-traffic template, CDN cache rules | |

Definition of done for every slice: tests pass (`make test`), the app runs locally
end to end, numbers spot-checked against NOAA by the maintainer, docs updated.
