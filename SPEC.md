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
  components/Dashboard.tsx      client orchestrator: place, theme, shared resources (D-015)
  components/TopBar.tsx         brand, place search (geocoder via our API), UTC clock, section nav
  components/Ticker.tsx         instrument strip
  components/SkyPanel.tsx       hero: verdict + facts; SkyView.tsx: volumetric sky render (D-016)
  components/NightPlanner.tsx   3-night outlook timelines
  components/Chain.tsx          Sun → Earth chain
  components/SunPanel.tsx       SDO image/movie, region overlay, X-ray, flares, regions
  components/CmeTracker.tsx     DONKI CMEs, countdown, Enlil player
  components/FieldPanel.tsx     interactive instrument charts (TimeSeries.tsx)
  components/ForecastPanel.tsx  NOAA scales, discussion, notices, 27-day calendar
  lib/useResource.ts            same-origin polling hook (visible-only, lazy, last-good)
  lib/sky.ts, lib/solar.ts      pure geometry (tested)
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

### Additions (2026-11-26, D-012…D-014)

| Endpoint | Cache | Returns |
|---|---|---|
| `/v1/now` (+) | 30 s | `drivers` (clock angle, Newell coupling, pressure, ≈arrival at Earth, southward-Bz run, 30-min mean Bz, 3 h coupling sparkline, `shock`: possible interplanetary shock in the last 12 h or null — D-026), `hemiPower`, `dst` (latest + 24 h min), `protons` (≥10/≥100 MeV, S-scale), `f107`, `cmes` (7-day count + modeled Earth arrivals); `sun[].movieUrl` |
| `/v1/aurora/point` (+) | 60 s | `local`: geomagnetic latitude, Kp needed, Sun elevation, Moon (alt, illumination, phase), next dark window |
| `/v1/aurora/outlook?lat=&lon=` | 60 s, rate-limited | 3 nights, starting with the current or coming night (a night whose darkness has ended is dropped): astronomical dark window, Moon, per-3h-bin NOAA Kp × darkness → level, best window, `kpCoveredUntil`; `clouds` (Open-Meteo hourly: cloud total/low/mid/high plus `tempC`, `feelsC`, `windKmh`, `gustKmh`, `precipProb`, `visKm` — each null when missing — and per-night/per-bin means) or `cloudsStatus: unavailable`; IANA `timezone` |
| `/v1/places/search?q=` | 1 h, rate-limited | up to 8 places (name, admin1, country, lat/lon, timezone) |
| `/v1/space/hemipower?hours=` | 60 s | today's hemispheric power series |
| `/v1/space/dst` | 60 s | Kyoto Dst, hourly, ~7 d |
| `/v1/space/protons` | 60 s | GOES ≥10/≥100 MeV, 24 h |
| `/v1/space/outlook27` | 30 min | 27-day F10.7 / Ap / max Kp table |
| `/v1/space/stormprob` | 5 min | NOAA 3-day probabilities of active / G1 / G2 / G3+ per UTC day |
| `/v1/space/discussion` | 5 min | NOAA forecast discussion sections |
| `/v1/space/cmes` | 5 min | DONKI CMEs, 7 days (newest Enlil run only) |
| `/v1/space/enlil?step=` | 5 min | Enlil frame list with our proxy URLs |
| `/v1/space/enlil/{name}` | immutable | proxied frame (allow-listed names only) |
| `/v1/sun/regions` | 5 min | active regions (newest day) with flare probabilities |
| `/v1/sun/flares` | 60 s | 7-day flare list |
| `/v1/sun/{band}.mp4` | immutable with `?t=` | 48 h SDO movie, Range requests |
| `/v1/aurora/history?hours=1..12&step=5..60` | 2 min | OVATION runs recorded by SolarRadar (compact cells ≥ 5%), for the map replay; missed runs are gaps |
| `/v1/sky/nearby?lat=&lon=` | 60 s, rate-limited | 13 points (the cell, ~110 km ring, ~220 km cross): distance/compass, cloud now and mean over tonight's dark window (Open-Meteo, one multi-location call), live verdict, Kp needed; `best` = clearest point ≥ 20 pp better than here, else null |
| `/v1/kp/verification?days=1..60` | 5 min | per 3-h bin: NOAA's prediction seen 21–27 h and 0–6 h ahead, observed Kp; skill (MAE, bias, % within 1 Kp, storm hits/false alarms) per lead (D-020) |
| `/v1/aurora/month?lat=&lon=` | 30 min, rate-limited | each remaining day of NOAA's 27-day outlook: largest Kp, this place's dark hours, Moon illumination and moon-up hours while dark, level vs Kp needed, ranking score |
| web `/calendar.ics?lat=&lon=&label=&min=` | 30 min | Subscribable iCalendar of aurora windows for a place: merged dark 3-h bins ≥ threshold from the outlook, plus top long-range nights (all-day); stable UIDs; REFRESH-INTERVAL 3 h |
| web `/card/{place,month,space,cme,now}?f=og\|square\|story` | 2–5 min | Live share PNG (D-029). place/month: `city=<slug>` or `lat=&lon=&label=`; 503 when its data is unavailable |
| web `/now` | ISR 2 min | Every listed place with a chance and a dark sky right now (og:image = now card) |
| web `/at/<lat>/<lon>?n=<name>` | per request | Shareable page for any whole-degree place (noindex), og:image = place card |
| `POST /v1/sightings` | — | `{lat, lon, intensity: camera\|faint\|visible\|strong, client}` → 201 `{report, replaced, near}` (near = within 300 km, last hour); 409 daylight / moved too soon; 429 cell full or rate-limited (D-032) |
| `/v1/sightings?hours=1..24` | 30 s | Unverified visitor reports aggregated per whole-degree cell: count, latest, strongest, byIntensity |
| `/v1/push/key` | 1 h | `{enabled, publicKey}` (VAPID, base64url) |
| `POST /v1/push/subscribe` | — | JSON `{endpoint, keys{p256dh,auth}, lat, lon, level: low|possible|likely, label, clearOnly?, quietFrom?, quietTo?, evening?, tz?}` → 201; known push services only (D-017); up to 5 places per endpoint, 409 beyond (D-025); options D-043 |
| `/v1/storm/rank?kp=` | 60 s | last UT day (before the last 3) whose max Kp reached the level — the fresh NOAA 1-min estimate when `kp` is omitted — and how many days since 1932 did, from GFZ Potsdam (D-045) |
| `POST /v1/push/unsubscribe` | — | `{endpoint, lat?, lon?}` → 200 (idempotent); with lat/lon removes one place, without removes all (D-025) |
| `POST /v1/push/places` | — | `{endpoint}` → that browser's places `{lat, lon, level, label, clearOnly, quietFrom, quietTo, evening}` (the endpoint is the credential; POST keeps it out of URLs/logs) |
| `POST /v1/push/test` | — | `{endpoint}` → sends a confirmation; 1/min |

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
| 3 | OG share images per page (`/opengraph-image`, live data, drawn oval) | ✅ 2026-11-26 |
| 4 | City pages `/aurora/[city]` (119 places at the time, now 122; ISR 5 min) + `/aurora` ranking + sitemap.xml + robots.txt | ✅ 2026-11-26 |
| 5 | Web Push alerts: stdlib RFC 8291/8292, threshold notifier, JSON store, service worker, PWA manifest (D-017) | ✅ 2026-11-26 |
| 6 | Explainer pages `/learn/*` with live values: Kp, Bz, OVATION, "why the forecast was wrong" | ✅ 2026-11-26 |
| 7 | Aurora map from `/v1/aurora/grid` (canvas, Natural Earth coastlines, no map token) — D-011 | ✅ 2026-11-26 |
| 8 | Space-physics layer + second-wave feeds + outlook API (D-012…D-014) | ✅ 2026-11-26 |
| 9 | Dashboard v2 (D-015) + volumetric sky view (D-016) | ✅ 2026-11-26 |
| 10 | Aurora replay (recorded OVATION runs), "happening now" places, storm-mode refresh | ✅ 2026-11-26 |
| 11 | Clearer skies within a drive (`/v1/sky/nearby`, D-019) | ✅ 2026-11-26 |
| 15 | Storm-watch push notices (D-022), globe view (D-023), daily briefing, embeddable widget `/embed/[city]` (framable; all else `frame-ancestors 'none'`) | ✅ 2026-11-26 |
| 14 | "Already on its way" (time-shifted L1 wind), 4-week trip planner per place, skip links, production image fixes (D-021) | ✅ 2026-11-26 |
| 13 | NOAA Kp forecast skill tracking (D-020), NOAA R/S/G "levels now" with impacts | ✅ 2026-11-26 |
| 12 | Storm mode: CDN rules, capped page staleness, cacheable share images, measured origin capacity (docs/storm-mode.md) | ✅ 2026-11-26 |
| 16 | Atom alerts feed, L1 shock detection (D-026), calendar subscription, developers page | ✅ 2026-11-26 |
| 26 | "Polar night" theme: indigo sky, layered surfaces, aurora accents with meaning, one colour per category, share cards matched; AA-verified (D-038) | ✅ 2026-11-28 |
| 25 | Plan view: cloud-aware best-night rule everywhere (tested), best-bet banner with generated reason + comparison, card cloud warnings, folded chart key (D-037) | ✅ 2026-11-28 |
| 24 | Live map view: summary tiles, segmented colour scale, ranked live list beside the map, grouped toolbar, sticky map (D-036) | ✅ 2026-11-28 |
| 23 | Tonight view: at-a-glance condition ratings, grouped actions, folded alert details, weather tiles, details reordered (D-035) | ✅ 2026-11-28 |
| 22 | SVG icon set; Plan tiles + score calendar; CME arrival window + speed chart; synced, keyboard-operable instrument charts with Bz shading; Kp level colours (D-034) | ✅ 2026-11-28 |
| 21 | IA redesign: five hash-routed categories with sub-tabs; tables → tiles, heat grid, timelines, region cards, bullet charts; Explore cards (D-033) | ✅ 2026-11-28 |
| 20 | "I see aurora" visitor reports: store, API, hero button, near-you line, map diamonds, /now section, privacy page (D-032) | ✅ 2026-11-28 |
| 19 | Competitor review (since removed); data-driven motion: live solar-wind stream, what-if Kp line, live value easing (D-031) | ✅ 2026-11-28 |
| 18 | Share cards (4 kinds × 3 formats), share sheet with image sharing, section share buttons, /at pages, domain-agnostic snippets/feeds (D-029) | ✅ 2026-11-26 |
| 27 | "Mission Control" HUD redesign: console look, Tonight layout, wireframe live backdrop (D-039–D-041, D-050) | ✅ 2026-12-02 |
| 28 | Learn articles centred with a side rail; `/now` rebuilt with stats, live oval map, grouped list; city pages two-column (D-048) | ✅ 2026-12-02 |
| 29 | Storm Live + storm-size panel (D-042); GFZ Kp archive and `/v1/storm/rank` (D-045) | ✅ 2026-12-02 |
| 30 | Smarter alerts: clear skies only, quiet hours, evening heads-up (D-043); camera helper module (D-044) | ✅ 2026-12-02 |
| 31 | Place switch beside the search box with on-device GeoNames names (D-046, D-047, D-049); share sheet with native image sharing; tunnel production mode | ✅ 2026-12-02 |
| 32 | Audit: trusted proxy header, VAPID subject, Go 1.27, Prettier, CI checks, open-source governance (D-051, D-052) | ✅ 2026-12-02 |
| 17 | Tonight's call + outdoor conditions + Open-Meteo commercial key (D-027); hour-by-hour strip and "where to look" compass (D-028); phone layout (answer first, bottom tab bar); city pages and share cards carry the call | ✅ 2026-11-26 |

Definition of done for every slice: tests pass (`make test`), the app runs locally
end to end, numbers spot-checked against NOAA by the maintainer, docs updated.
