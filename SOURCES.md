# SOURCES.md — every upstream data source

Authoritative list. If you add, remove, or change a source, update this file in
the same change (CLAUDE.md §2.5). Every URL below was fetched and inspected on
**2026-11-25**; real payloads are saved under `ingest/internal/parse/testdata/`.

> **Maintainer TODO (human, before any public deployment):** re-read each provider's current
> terms/usage policy yourself and confirm the attribution lines below. The
> licensing notes here reflect general knowledge of US-government data policy,
> not a legal review.

## Licensing summary

| Provider | License status | Attribution we display |
|---|---|---|
| NOAA SWPC | US federal government work — public domain in the US | "Data: NOAA Space Weather Prediction Center" |
| NASA SDO | NASA imagery is generally not copyrighted; NASA asks for credit | "Images courtesy of NASA/SDO and the AIA, EVE, and HMI science teams" |
| Natural Earth | Public domain (no attribution required; we credit it anyway) | "Coastlines: Natural Earth" (under the aurora map) |
| NASA CCMC DONKI (via api.nasa.gov) | US government work; NASA asks for credit | "CME analyses: NASA CCMC DONKI" |
| Open-Meteo | Data CC BY 4.0; **free API is for non-commercial use** — maintainer has chosen to stay on Open-Meteo; for a commercial launch buy their plan and set `OPEN_METEO_API_KEY` (switches to `customer-api.open-meteo.com` / `customer-geocoding-api.open-meteo.com`, key as `apikey=` query param, never logged or returned in errors) | "Weather and place search: Open-Meteo.com (CC BY 4.0)" |
| GFZ Potsdam (Kp since 1932) | Kp, ap, Ap: **CC BY 4.0** (file header, fetched 2026-12-02). The same file's sunspot number is CC BY-NC 4.0 (WDC-SILSO) — we parse it out and never store or show it. Cite Matzka et al. 2021, Space Weather, doi:10.1029/2020SW002641; data doi:10.5880/Kp.0001 | "Kp since 1932: GFZ Helmholtz Centre for Geosciences (CC BY 4.0), Matzka et al. 2021" (storm-size panel) |
| GeoNames (place names) | **CC BY 4.0** (download readme, fetched 2026-12-02). Data provided "as is". Vendored, not fetched at run time | "names: GeoNames" (linked) on the "Your location" card |

Approval: the maintainer explicitly approved additional sources on 2026-11-26
(CLAUDE.md §5), and the GFZ Kp archive and GeoNames on 2026-12-02 (D-045, D-047). Each was fetched and inspected that day; fixtures saved.

Neither provider endorses SolarRadar; we must not imply that they do (no
NOAA/NASA logos as branding).

## Feeds

Cadence = how often our ingest polls. "Stale after" = data age (from the data's
own timestamp, not fetch time) beyond which the UI shows a staleness warning.

| Feed id | URL | Cadence | Stale after | Notes / quirks |
|---|---|---|---|---|
| `kp_3h` | `https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json` | 10 min | 9 h | Array of objects `{time_tag, Kp, a_running, station_count}`, oldest first, ~7 days, 3-hour bins. `time_tag` is the bin **start** and has **no zone suffix — it is UTC**. A bin is published after it ends, so the newest bin start is normally 3–6 h old; 9 h = one missed bin. |
| `kp_forecast` | `https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json` | 30 min | 12 h | `{time_tag, kp, observed, noaa_scale}`; `observed` ∈ `observed`/`estimated`/`predicted`. Covers past week + ~3 days ahead. Lower-case `kp` here vs `Kp` above. **NOAA labels the current and the next (future) bin `estimated`**, so freshness keys off `observed` bins only. |
| `kp_1m` | `https://services.swpc.noaa.gov/json/planetary_k_index_1m.json` | 1 min | 15 min | `{time_tag, kp_index, estimated_kp, kp}`; ~6 h of 1-minute *estimated* Kp. Label as estimate. |
| `wind` | `https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json` | 2 min | 15 min | ~3 MB raw / ~120 KB gzip, **newest first**, ~24 h, **interleaves SOLAR1 (SWFO-L1), ACE, IMAP**. Use only `active == true` rows (D-003). Fields: `proton_speed` km/s, `proton_density` p/cm³, `proton_temperature` K. |
| `mag` | `https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json` | 2 min | 15 min | Same multi-spacecraft layout. Fields: `bt`, `bz_gsm` nT. Use `active == true` only. |
| `xrays` | `https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json` | 5 min | 20 min | GOES primary, oldest first, two channels per minute: `energy` `0.1-0.8nm` (long — **flare class uses this one**) and `0.05-0.4nm`. `flux` W/m². |
| `flares` | `https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json` | 2 min | 20 min | 1-element array: `current_class`, latest event `begin/max/end` times and classes. `end_time` is null while a flare is in progress. |
| `ovation` | `https://services.swpc.noaa.gov/json/ovation_aurora_latest.json` | 5 min | 30 min | ~900 KB raw / ~150 KB gzip. `Observation Time`, `Forecast Time`, `coordinates: [[lon, lat, prob], …]` — 360 × 181 = **65,160** cells, lon 0..359 outer loop, lat −90..90 inner loop, prob 0–100. Upstream `cache-control: max-age=60`. |
| `scales` | `https://services.swpc.noaa.gov/products/noaa-scales.json` | 5 min | 1 h | Object keyed `"-1"` (yesterday), `"0"` (now), `"1".."3"` (forecast days). Values are **strings** (`"0"`) or null. |
| `alerts` | `https://services.swpc.noaa.gov/products/alerts.json` | 5 min | 6 h | Newest first. `{product_id, issue_datetime, message}`; `issue_datetime` like `2026-11-25 08:33:12.430` (UTC, space separator). Message is CRLF/LF-mixed free text. |
| `sun` | `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_{0193,0171,0304,HMIIC}.jpg` | 15 min | 2 h | JPEG ~130–230 KB. Upstream sends `no-cache` + `Last-Modified`; we use `Last-Modified` as the image timestamp and serve our cached copy to users. |

### Second wave (added 2026-11-26, DECISIONS D-013)

| Feed id | URL | Cadence | Stale after | Notes / quirks |
|---|---|---|---|---|
| `hemi_power` | `https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt` | 5 min | 30 min | Fixed-width text, `#` comments. Columns: observation time, forecast time (`YYYY-MM-DD_HH:MM`, UTC), North GW, South GW. Today only (resets at 00 UTC). OVATION-modeled. |
| `dst` | `https://services.swpc.noaa.gov/products/kyoto-dst.json` | 30 min | 4 h | Kyoto quick-look Dst, hourly, ~7 days, `{time_tag, dst}` (integer nT). Preferred over `json/geospace/geospace_dst_1_hour.json`, which is a *model* estimate. |
| `kp_archive` | `https://kp.gfz.de/app/files/Kp_ap_Ap_SN_F107_since_1932.txt` (old host `kp.gfz-potsdam.de` 301-redirects here) | 12 h | 72 h | GFZ daily file since 1932-01-01: 40 `#` header lines, then one fixed-width row per UT day — date, 8 × 3-hour Kp (thirds as decimals, `-1.000` = missing), 8 × ap, Ap, SN, F10.7obs/adj, D (0 = nowcast, 1/2 = definitive). ~5.5 MB / ~34,700 rows; updated daily ~23:10 UTC with the previous UT day. We keep per day only max Kp, Ap and the definitive flag. A file with < 30,000 valid days is rejected as truncated. Fixture: `gfz_kp_archive.txt` (real header + real rows). |
| `protons` | `https://services.swpc.noaa.gov/json/goes/primary/integral-protons-1-day.json` | 5 min | 30 min | 8 energy channels interleaved per 5-min step; we keep `>=10 MeV` (NOAA S-scale) and `>=100 MeV`. |
| `regions` | `https://services.swpc.noaa.gov/json/solar_regions.json` | 1 h | 48 h | ~30 days of daily reports; we keep the newest `observed_date`. `location` like `N15W75` (W positive from central meridian). Flare probabilities 0–100. |
| `flares7` | `https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json` | 10 min | 1 h (poll success) | Event list; an empty week is valid. |
| `f107` | `https://services.swpc.noaa.gov/json/f107_cm_flux.json` | 6 h | 72 h | Newest first, 3 readings/day (Penticton). |
| `outlook27` | `https://services.swpc.noaa.gov/text/27-day-outlook.txt` | 6 h | 9 days | Weekly text table: date, F10.7, Ap, largest Kp. `:Issued:` line is the data time. |
| `geomag3` | `https://services.swpc.noaa.gov/text/3-day-geomag-forecast.txt` | 30 min | 30 h | Text: Ap forecast, **probabilities** (Active / Minor / Moderate / Strong-Extreme storm, `a/b/c` for 3 UTC days; one table, no mid/high-latitude split in the current product), and a 3-hour Kp table. Dates like `26 Nov-28 Nov` (year from `:Issued:`, New Year handled). |
| `discussion` | `https://services.swpc.noaa.gov/text/discussion.txt` | 30 min | 30 h | Forecasters' prose, 4 sections × (24 hr Summary, Forecast). Hard-wrapped lines are re-joined; words verbatim. |
| `enlil` | `https://services.swpc.noaa.gov/products/animations/enlil.json` | 1 h | 96 h | List of ~169 hourly frame URLs `/images/animations/enlil/enlil_com2_<run>_<YYYYMMDDTHHMMSS>.jpg` (~94 KB each) spanning ≈ −2…+5 days of the run. Frames are proxied **on demand** through our API (allow-listed names, cached 48 h, ~every 3rd frame). |
| `cme` | `https://api.nasa.gov/DONKI/CME?startDate=<now−7d>&endDate=<now>` | 3 h | 12 h (poll success) | Key in `X-Api-Key` header (env `NASA_API_KEY`, default `DEMO_KEY` ≈ 10 req/h). `kauai.ccmc.gsfc.nasa.gov` was unreachable again on 2026-11-26. Each CME lists several WSA-Enlil runs; **only the newest run counts** (older runs duplicate impacts). Times like `2026-11-25T13:26Z` (no seconds). |
| `sunmovie_*` | `https://sdo.gsfc.nasa.gov/assets/img/latest/mpeg/latest_512_{0193,0171,0304,HMIIC}.mp4` | 1 h | 26 h | Regenerated by SDO only a few times a day (observed: 17:32 UTC, unchanged at 22:55 while stills updated every 15 min). 48 h SDO movies, 3–12 MB, `Last-Modified` = timestamp. 5-min request timeout. Served to users with Range support, loaded only when they press play. |

### On demand (per location, DECISIONS D-014)

| Use | URL | Cache | Notes |
|---|---|---|---|
| Cloud cover + conditions | `https://api.open-meteo.com/v1/forecast?latitude=<int>&longitude=<int>&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,precipitation_probability,visibility&forecast_hours=78&past_hours=3&timezone=auto&timeformat=unixtime` | 1 h per 1° cell | `timeformat=unixtime` gives absolute times (DST-safe); `timezone=auto` still returns the IANA zone for display. **Use `forecast_hours`, not `forecast_days`**: with `past_hours`, `forecast_days` is ignored (16 days returned). |
| Clouds around a place | same forecast URL with comma-separated `latitude`/`longitude` (13 points), `forecast_hours=36`, `timezone=GMT` | 1 h per centre cell | Returns a JSON **array**, one object per location, in request order. Charged as 13 calls against our daily budget (fair use). |
| Place search | `https://geocoding-api.open-meteo.com/v1/search?name=<q>&count=8&language=en&format=json` | 24 h per query | Returns name, admin1, country, lat/lon, IANA timezone, population. |

Global limits (code: `ingest/internal/ondemand`): 2 req/s sustained, burst 10,
8,000 calls/UTC day (Open-Meteo free tier: 10,000; with a key, `OPEN_METEO_DAILY_BUDGET`). Weather variables ride the same cloud request (no extra calls); alert options (D-043: clear-skies-only alerts, the evening heads-up) reuse the same cached client and daily budget, fetching a cell only when an alert for it is due; each is range-checked and null when missing or implausible. Beyond that the API answers
"unavailable" and the UI says so.

### Static geography (vendored, not polled)

| Asset | Source | Served as | Notes |
|---|---|---|---|
| Land polygons, 1:110m | `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_land.geojson` (Natural Earth's official repo, tag v5.1.2; sha256 `9e0729ee…2835d9`, fetched 2026-11-26) | `web/public/geo/land-110m.v1.json` | Packed by `scripts/build-land.mjs` to integer tenths of a degree (~47 KB, ~19 KB gzip). Fetched once by a maintainer, committed, served from our own origin with an immutable cache. Not a runtime feed: the browser and the ingest service never contact Natural Earth. Bump `v1` on any change. |

### Not used (and why)

- `products/solar-wind/plasma-*.json`, `mag-*.json` — **404 as of 2026-11-25** (retired). Older tutorials still reference them.
- `products/summary/solar-wind-*.json` — tiny and convenient but don't state which spacecraft produced the value; we derive "now" from RTSW instead so we can name the source.
- NASA DONKI — unreachable in Session 0 (D-007).

## Known failure modes (all have regression tests)

- **Partial reads:** NOAA rewrites files in place; a fetch can return truncated JSON with HTTP 200 (captured 2026-11-25 → `testdata/xray_flares_truncated.json`). Parse failure keeps the last good value and counts as a failed poll.
- **Spacecraft mixing** in RTSW (D-003).
- **Future `estimated` Kp bins** (above).

## Politeness rules (enforced in code, `ingest/internal/feeds`)

- One poll per feed per cadence, regardless of user count.
- `If-None-Match` / `If-Modified-Since` on every request; gzip accepted.
- 20 s request timeout; on 429/5xx/network errors exponential backoff with
  jitter, capped at 10 min.
- Descriptive `User-Agent: SolarRadar/<version> (+https://github.com/AxatSachani/solar-radar)`.

## First-party: visitor "I see aurora" reports (D-032)

Not an upstream provider: reports submitted by our own visitors via
`POST /v1/sightings`. Unverified; never used in any forecast, alert or card.
Stored per whole-degree cell for 24 h; public view is aggregated
(`GET /v1/sightings?hours=1..24`). No attribution required.

## Vendored: GeoNames place names (D-047)

`web/public/geo/places-v1.json` (~1.2 MB, ~430 KB gzipped), built by
`web/scripts/build-places.mjs` from `https://download.geonames.org/export/dump/`
`cities15000.zip` (34,256 places with population > 15,000 or capitals),
`admin1CodesASCII.txt` and `countryInfo.txt`, downloaded 2026-12-02. Kept per place:
name, lat/lon to 0.01°, admin1 name, country name, log10 population. Licence CC BY 4.0.
Never fetched at run time from GeoNames: the browser loads our copy only when someone
presses "Use my location", and matches the position on the device. To refresh, rerun
the script (instructions at its top) and bump the file version (`places-v2.json`)
since `/geo/*` is cached as immutable.

