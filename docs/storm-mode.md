# Storm mode: surviving a 100× traffic spike

Major geomagnetic storms bring 50–100× normal traffic within minutes, mostly
people refreshing the home page, a city page, or a shared link. The design goal
(CLAUDE.md §7–8) is that such a night costs almost nothing and never takes the
origin down. This is how, and what to configure.

## What the app already does

| Layer | Behaviour |
|---|---|
| Upstream | Independent of traffic: each feed is polled once per cadence; per-location forecasts are cached per 1° cell and budgeted (D-004, D-014). |
| Go API | Every response sets `Cache-Control` with `s-maxage` (30 s for `/v1/now`, 60 s for series/verdicts, 5 min for slow data, immutable for versioned images/movies/frames). Location queries are rounded to 1°, so the verdict/outlook key space is ≤ 65,160 URLs. |
| Next.js pages | ISR: rendered at most every 30 s per page (`s-maxage=30, stale-while-revalidate=570`; `expireTime` 600 s caps staleness at 10 min). |
| Share images | Regenerated at most every 5 min; `s-maxage=300`. |
| Client | Polls only while the tab is visible; in storm conditions (Kp ≥ 5) refreshes `/v1/now` every 30 s — exactly the CDN TTL, so the extra refreshes are CDN hits. |
| Static | Fonts, JS, geography (`/geo/*.v1.json`) and app icons are immutable. |

## Measured origin capacity (laptop, M-series, 2026-11-26)

`ab -k`, all responses 200:

| Endpoint | Concurrency | Requests/s | p99 |
|---|---|---|---|
| Go `/v1/now` (full snapshot) | 100 | ~12,900 | 33 ms |
| Go `/v1/aurora/grid` (87 KB) | 50 | ~18,000 | 7 ms |
| Next `/aurora/tromso` (ISR hit) | 30 | ~1,460 | 45 ms |

A small VPS is several times slower, but with the CDN below the origin sees
roughly one request per cacheable URL per TTL per CDN location, not one per user.

## Cloudflare configuration (proxied DNS)

1. **Cache Rule: "API respects origin"** — *When* URI path starts with `/api/v1/`
   and does not start with `/api/v1/push/` and is not `/api/v1/health` →
   *Eligible for cache*, **Edge TTL: use cache-control header**, **Browser TTL:
   respect origin**, cache key: include the full query string (lat/lon are part
   of the key).
2. **Cache Rule: "Pages"** — *When* hostname is the site and URI path does not
   start with `/api/` → *Eligible for cache*, Edge TTL: use cache-control header.
   (Next sends `s-maxage`; Cloudflare only caches HTML when a rule says so.)
3. **Bypass** `/api/v1/push/*` (writes) and `/api/v1/health` (no-store anyway).
4. Turn on **Tiered Cache** so most CDN locations fill from a few upper tiers
   instead of the origin.
5. Set `TRUST_PROXY=cloudflare` on the ingest service so per-client rate limits use
   `CF-Connecting-IP`, **and** firewall the origin so only Cloudflare's IP ranges can
   reach ports 80/443 — otherwise anyone can send that header and dodge the limits
   (D-051). Without Cloudflare, keep `TRUST_PROXY=1` (Caddy's `X-Forwarded-For`).

## During a storm

- Watch `https://<domain>/api/v1/health`: every feed should stay `fresh`. NOAA
  itself sometimes slows down under storm load; our backoff (D-004) handles it
  and the UI shows "out of date" with the age instead of guessing.
- Push fan-out (D-017) runs every 5 min; at > 20k subscribers move to the
  queued sender noted in DECISIONS.
- The first cost wall is CDN egress for Sun images/movies (only loaded on
  demand) and share images; see DECISIONS "Scale triggers".
