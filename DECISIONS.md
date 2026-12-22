# DECISIONS.md — SolarRadar

Append-only log. Never rewrite an entry; supersede it with a new one that
references the old number. Each entry records the *why* and the *trigger* that
should make us revisit it.

---

## D-001 · Two services: Go ingest/API + TypeScript web (2026-11-25)

**Decision.**
- `ingest/` — **Go** (stdlib only for HTTP/JSON). One long-running binary that
  polls every upstream feed, validates, normalizes, tracks feed health, persists
  last-good snapshots, and serves our read-only JSON API + proxied Sun images.
- `web/` — **Next.js (App Router) + TypeScript**. Server-renders pages (SEO, OG
  images later), reads from the Go API, and is the only thing users load.

**Why Go for ingest/API (not Node, not Python).**
- The job is a forever-running I/O daemon: ~10 feeds on independent schedules,
  conditional GETs, backoff, in-memory state. Goroutines + `time.Ticker` model
  this directly; one static ~10 MB binary deploys anywhere; idle RAM ~15–25 MB.
- It also serves the hot read path. During a G4/G5 storm the CDN absorbs most
  reads, but cache misses and per-location aurora lookups land here. Go handles
  thousands of req/s on the smallest VPS with no tuning.
- Python was considered (numpy/astropy for future nowcasting). Not needed yet:
  the OVATION grid is a 65k-cell lookup and solar position is ~40 lines of math.
  **Revisit trigger:** if we build our own aurora model/ML, add a *separate*
  Python worker that writes results the Go API serves — don't port the API.

**Why Next.js for web.** City pages and explainers must be static/SSR for
search; OG share images are first-class (CLAUDE.md §7); frontend is TS anyway.

**Cost of this choice (accepted).** Two toolchains and the response types exist
in Go and TS. Mitigation: the API contract lives in `SPEC.md`; `web/lib/types.ts`
mirrors it; parser tests pin the Go side. **Revisit trigger:** if contract drift
causes a production bug, generate TS types from Go structs (e.g. tygo).

---

## D-002 · No database at MVP; atomic JSON snapshots on disk (2026-11-25)

**Decision.** Each feed's last-good normalized value is kept in memory and
written atomically (`tmp` + `rename`) to `DATA_DIR/<feed>.json`, reloaded on
start with its original data timestamps (so staleness after a restart is honest).

**Why.** Every history window we display (Kp 7 days, solar wind 24 h, X-ray
24 h) already comes from NOAA. A DB would add ops load for no user-visible gain.

**Revisit trigger:** we need history beyond upstream windows (storm replays,
"this day last year", our own archive) or push subscriptions (slice 5) →
add SQLite (pure-Go `modernc.org/sqlite`, no CGO) before reaching for Postgres.

---

## D-003 · Solar wind: use only the spacecraft NOAA marks `active` (2026-11-25)

**Finding.** `json/rtsw/rtsw_wind_1m.json` and `rtsw_mag_1m.json` interleave
three spacecraft (SWFO-L1 as `SOLAR1`, ACE, IMAP), newest first, each row with
an `active` flag. Mixing them produces a physically meaningless series.

**Decision.** Series and "current" readings use only `active == true` rows; the
UI names the active spacecraft. If no active rows exist, the feed is `down` —
we never fall back to an inactive spacecraft silently.

**Revisit trigger:** NOAA changes the flag semantics or a spacecraft handover
causes gaps (we'd show the gap, then decide whether labeled fallback is honest).

---

## D-004 · Poll cadences tied to upstream update rates + conditional GETs (2026-11-25)

Upstream is hit once per cadence regardless of user count. All requests send
`If-None-Match`/`If-Modified-Since` and accept gzip (rtsw wind is ~3 MB raw,
~120 KB gzipped). Cadences are in `SOURCES.md`. Backoff on 429/5xx/network
errors is exponential with jitter, capped at 10 min.

---

## D-005 · Aurora verdict is a documented heuristic, labeled "modeled" (2026-11-25)

OVATION gives probability of aurora *overhead* per 1° cell for the next
~30–90 min. People also see aurora low on the poleward horizon. Our verdict
combines overhead probability, the max probability within 5° poleward, and sun
elevation (daylight/twilight). Thresholds are in `SPEC.md`, unit-tested, and
shown to users as a model, not a promise.

**Revisit trigger:** user reports or verified sightings consistently disagree
with the verdict at some latitude band → recalibrate thresholds, record why.

---

## D-006 · Browser sends coordinates rounded to 1° (2026-11-25)

The OVATION grid is 1°, so finer coordinates add no accuracy. Rounding in the
browser means our server never receives a precise location (privacy, §9), and
it makes aurora lookups CDN-cacheable (≤ 65,160 distinct keys).

---

## D-007 · DONKI deferred (2026-11-25)

Both known DONKI endpoints (`api.nasa.gov/DONKI/*`, `kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/*`)
failed during Session 0 (404 / no connection). Live flare data comes from GOES
X-ray instead (better for "now" anyway). **Revisit trigger:** CME arrival
countdowns (v2) — re-verify DONKI's current endpoint before building on it.

---

## Scale triggers (when to upgrade what)

| Signal | Upgrade |
|---|---|
| Origin CPU > 50% sustained or p95 API > 200 ms | Raise CDN TTLs first; then 2nd VPS behind LB |
| Storm-night CDN bandwidth bill becomes non-trivial | Shrink Sun images (WebP, 512 px default) |
| Push subscribers > ~20k (D-017) | SQLite store + concurrent send queue |
| Need history beyond upstream windows | SQLite (D-002) |

---

## D-008 · Hand-rolled SVG charts, no chart library (2026-11-25)

CLAUDE.md §4 suggested D3 or recharts. The MVP needs two simple charts (Kp bars,
two line series). Hand-rolled SVG is ~200 lines, adds zero dependencies, renders
on the server, and lets us draw data gaps as gaps and estimate/forecast as
distinct fill styles exactly as §2.6 requires. **Revisit trigger:** we need
zoom/pan, brushing, or more than ~5 chart types → adopt D3 (scales/shapes only).

## D-009 · Web runtime dependencies kept to four (2026-11-25)

`next`, `react`, `react-dom`, `@fontsource/atkinson-hyperlegible` — pinned exact.
Font is self-hosted (no Google Fonts request: privacy §9, works offline in dev).
Atkinson Hyperlegible was chosen for low-vision legibility: the core use is
reading a phone outdoors in the dark.

## D-010 · Night-vision (red) theme meets WCAG AA (2026-11-25)

Red-on-black preserves dark adaptation. Text `#ff5555` (6.6:1) and muted
`#d43f3f` (4.6:1) on black, so the mode stays within §2.7. Icons use
`currentColor` so nothing non-red appears in that mode.

## D-011 · Aurora map: canvas, polar projection, raw 1° cells (2026-11-26)

**Decision.** The map (slice 7) is a hand-written `<canvas>` renderer
(`web/components/AuroraMap.tsx`, math in `web/lib/auroraMap.ts`), no map library
or tile server. Azimuthal-equidistant polar view per hemisphere, edge at 30°,
rotated so the chosen place (else local midnight) sits at the bottom: standing
there and facing the pole matches the real sky.

- **No smoothing or interpolation.** Each 1° OVATION cell is drawn as-is, in four
  bands whose edges ARE the verdict thresholds (5/10/20/50%), each named in a
  text legend (§2.1, §2.7).
- **View line** = per longitude, the most equatorward whole degree where our
  verdict (D-005) would give at least "low" with a dark sky. It is computed by a
  line-for-line TS port of the Go activity logic, pinned by a test against
  golden values printed from Go on the real fixture, so the map cannot disagree
  with the headline verdict.
- **Day/night** shading uses a TS port of `aurora.SunElevation` (same golden test)
  at the model's forecast time, with the verdict's sky thresholds.
- Coastlines: Natural Earth 1:110m, vendored (SOURCES.md). Loaded lazily with the
  grid only when the map nears the viewport (3G users who never scroll pay nothing).
- A text summary (peak cell, view line reach on the dark side) is the canvas's
  accessible name and is also shown visibly.

**Why not Leaflet/MapLibre/D3-geo.** One fixed projection and a 65k-cell grid
don't need them; zero new runtime dependencies (D-009 stays at four), and no
tile/token service (CLAUDE.md §4).

**Cost.** Two hand-ported algorithms (Go↔TS). Mitigated by the golden tests.
**Revisit trigger:** we need pan/zoom, an equirectangular "world" view, or a
second map type → adopt d3-geo (projections only) rather than growing this.
Per-frame cost (~0.4 M pixel inversions at 640 px) is fine on mid-range phones;
if animation (e.g. a model time-lapse) is added, precompute per-pixel cell
indices once per projection.

## D-012 · "Kp needed here" rule of thumb + 3-night outlook (2026-11-26)

**Decision.** For planning beyond OVATION's ~1 h horizon we combine NOAA's
3-hour Kp forecast with (a) computed darkness (Sun < −12°), (b) the Moon
(low-precision Astronomical Almanac formulas), and (c) the Kp a place needs:
the oval's equatorward edge is taken as |Λ| ≈ 66.5° − 2°·Kp (the linear
relation behind NOAA's classic Kp map, cf. Starkov 1994), with Λ the
**dipole** geomagnetic latitude (pole 80.8°N 72.7°W, IGRF 2025). Levels:
Kp ≥ need+1 "good", ≥ need "possible", ≥ need−1 "camera", else "unlikely".

Calibrated against aurora-chaser experience (tests): Tromsø any night,
Edinburgh ~Kp 4, London/Seattle/Minneapolis ~Kp 6, Moscow worse than
Edinburgh at the same latitude. Shown as "rule of thumb", never as a promise,
and kept separate from the OVATION "right now" verdict.

**Revisit trigger:** user sighting reports disagree by >1 Kp in a region →
switch to corrected geomagnetic coordinates (aacgmv2 via a Python worker, D-001)
or refit the constants.

## D-013 · Second wave of upstream feeds (2026-11-26)

Maintainer approved additional sources. Added (SOURCES.md): hemispheric power,
Kyoto Dst, GOES protons, active regions, 7-day flares, F10.7, 27-day outlook,
forecast discussion, WSA-Enlil frame list (NOAA); CMEs (NASA DONKI); 48 h SDO
movies. Same pipeline as D-004: scheduled, conditional, backoff, persisted,
fixture-tested. Derived physics (`internal/physics`): IMF clock angle, Newell
(2007) coupling, dynamic pressure, ≈L1→Earth delay at 1.5e6 km, and the
current southward-Bz run (gaps > 3 min end the run — we never claim unseen
minutes). Requests now carry per-feed timeouts (movies: 5 min) and optional
headers; **secrets only in headers**, because Go error strings contain URLs
and errors reach `/v1/health`.

**Cost.** RAM ~30 MB more (movies). **Revisit:** RAM > 256 MB → store movies on
disk and `ServeContent` from file.

## D-014 · On-demand, cached per-location fetching (2026-11-26)

CLAUDE.md §2.2/§3 say upstream is polled on a schedule. Cloud cover and place
search can't be: there are 65,160 1° cells and unbounded queries. Exception,
kept within the spirit (upstream load independent of user count, browser never
talks to providers): `internal/ondemand` keys requests to a 1° cell or a
normalized query, caches (1 h / 24 h), coalesces concurrent misses into one
call, and enforces a global token bucket (2/s, burst 10) and a daily budget
(8,000) — beyond which the UI shows "unavailable". Errors returned to clients
never contain upstream URLs.

**Revisit trigger:** daily budget exhausted on normal days → Open-Meteo paid
plan or a self-hosted Open-Meteo instance (it is open source).

## D-015 · Dashboard v2: an instrument, not a brochure (2026-11-26)

**Decision.** The home page was rebuilt around the question users bring
("can I see it, when, where do I look?") followed by the *why*:
1. Your sky — computed sky view + verdict + Kp-needed gauge, darkness, Moon,
   clouds, best window; 2. 3-night planner; 3. live map; 4. Sun → Earth chain
   (each stage's sentence is derived from its numbers by fixed rules);
5. the Sun (SDO image/48 h movie, NOAA regions, X-ray, flare log); 6. CMEs
   (DONKI + Enlil player); 7. instruments (interactive 1-min charts);
8. NOAA's forecast (3-day scales, forecasters' discussion, notices, 27-day).
A sticky ticker shows every headline reading with its state in words.

Design: hairline rules, tabular figures, mono micro-labels, one accent per
meaning; no stock imagery, no decorative illustration — every visual is drawn
from data (SVG/canvas). Runtime dependencies unchanged (D-009: four).

**SDO disk geometry.** Region markers use plate-scale radii (AIA 0.397, HMI
0.470 of the 1024-px frame), confirmed by limb measurement on live frames. NOAA
updates region positions during the day: un-rotated positions matched the
sunspots in the live HMI image to ~2°, rotating from 00 UTC overshot by ~12°,
so positions are used as reported.

## D-016 · Sky view is a volumetric rendering of OVATION (2026-11-26)

The hero "looking toward the pole" view replaces an illustrative SVG. For each
low-res pixel the line of sight is marched through the auroral emission layer
(100–250 km; green O 557.7 nm weighted near 115 km, red O 630 nm near 220 km)
on a spherical Earth, sampling the OVATION cell under each point. Intensity is
the emission-weighted MEAN probability (so a uniform 10% field stays faint)
with a capped √(slant) horizon brightening; the tone curve maps 10% → faint,
30% → clear, 60%+ → vivid. Daylight/twilight dim it exactly as the verdict's
sky rule does. Sky colour comes from the real solar elevation and azimuth;
the Moon is drawn at its computed position and phase. No model data → no
aurora drawn. (An earlier per-cell "curtain strip" version looked like a bar
chart and over-weighted near cells; superseded by this.)

## D-017 · Web Push alerts with the standard library; JSON-file store (2026-11-26)

**Decision.** `ingest/internal/push` implements RFC 8291 (aes128gcm message
encryption: ECDH P-256 + HKDF-SHA256 + AES-128-GCM) and RFC 8292 (VAPID ES256)
with Go's standard library — no web-push dependency. A notifier evaluates
every subscriber's 1° cell every 5 minutes with the SAME `aurora.Evaluate` the
site uses; it alerts when the level reaches the subscriber's threshold, never on
stale/missing model data (the verdict already requires a dark sky), at most once
per 6 h unless the level escalates (≥ 1 h later). TTL 1 h: a late aurora alert
is worthless. 404/410 from the push service deletes the subscription.

**Safety.** The only write endpoints (`POST /v1/push/*`) require JSON (blocks
cross-site form posts), cap bodies at 4 KB, reject unknown fields, are
rate-limited, and accept endpoints only on known push services (Google,
Mozilla, Apple, Microsoft) — subscriptions name a URL our server will POST to,
so this allow-list is SSRF protection. Location is re-rounded server-side.
The VAPID key is generated once into `DATA_DIR/push/vapid.key` (0600) or read
from `VAPID_PRIVATE_KEY`; it must never change once users subscribe.

**Store.** One JSON file, atomic rename. D-002 said "SQLite when push arrives";
superseded for now: a file holds 200k subscriptions (~80 MB worst case) and
avoids a CGO/large dependency. **Revisit trigger:** > 20k subscribers, or
evaluation + fan-out exceeding ~30 s per 5-min tick → SQLite (modernc) and a
send queue with worker pool (see Scale triggers).

## D-018 · Record OVATION runs for replay (2026-11-26)

NOAA publishes only the latest OVATION run. `internal/history` records each new
run (checked every 30 s) as compact cells ≥ 5% — the map's lowest band and the
verdict's lowest threshold, so nothing drawn is lost — keeping 12 h (144 runs,
~4 MB) in memory and in `DATA_DIR/history_ovation.json`. Replay frames are
exactly the runs received; a missed run is a gap, never interpolated. The
"happening now" list uses a tested TS port of the verdict's sky rule
(`lib/verdict.ts`) over the same grid, so it matches the API's verdict.
**Revisit:** if replays beyond 12 h or "this night last year" are wanted →
SQLite archive (D-002 trigger).

## D-019 · "Clearer skies within a drive" (2026-11-26)

Clouds end most aurora nights; chasers drive to gaps. `/v1/sky/nearby` samples
13 whole-degree points around the place (the cell, a ring at ~110 km, a cross at
~220 km; longitude steps widen with latitude so distances stay comparable) in
ONE Open-Meteo multi-location request, cached per centre cell for 1 h and
charged per location against the D-014 budget. Each point gets mean cloud over
the centre's dark window, the live OVATION verdict and its Kp needed. A point is
recommended only if ≥ 20 percentage points clearer (tie → lower Kp needed);
points without a forecast never win. Shown as a suggestion with a safety note,
never as a promise. **Revisit:** if users ask for longer drives → add a 330 km
ring (costs 4–8 more locations per call).

## D-020 · Track NOAA's Kp forecast skill (2026-11-26)

NOAA's Kp forecast product overwrites past predictions with observations, so
its accuracy is invisible to users. `internal/verify` records, every 10 min,
NOAA's "predicted" Kp for bins 21–27 h ahead (keeping the one nearest 24 h) and
0–6 h ahead (nearest 3 h), then attaches NOAA's observed Kp when published.
Skill per lead: mean absolute error, bias, share within 1 Kp, storm (Kp ≥ 5)
hits and false alarms. 60 days kept in `DATA_DIR/kp_verification.json`. Only
predictions we actually saw are stored; bins we missed are absent, not inferred.
Shown as "tracked by SolarRadar since …" so the sample size is always visible.

## D-021 · Production images verified end to end (2026-11-26)

Building and running the real images (not just `make dev`) found two deploy
bugs, both fixed: (1) the Go container could not write its `/data` volume
(distroless nonroot vs a root-owned volume): every persistence write failed,
so feeds did not survive restarts and push/history/verification were off —
the image now ships `/data` owned by uid 65532; (2) the web image lacked
`public/` (standalone output omits it), so `/sw.js` and `/geo/*` would 404.
Rule from now on: after deploy-affecting changes, `docker compose build` and
smoke-test the containers (README "Deploy").

## D-022 · Advance storm-watch notices (2026-11-26)

Subscribers also get one push per NOAA geomagnetic storm WATCH ("Gn
Predicted") when a Kp of 4+n reaches their threshold at their place (same
Kp-needed rule and LevelFor mapping as the planner). Only the newest watch
counts — each NOAA watch supersedes all prior ones (found in real data: two
watches within 24 h) — and watches older than 24 h are never sent. Sent keys
(product id + issue time) persist in `DATA_DIR/push/push_watches_sent.json`
so restarts never resend.

## D-023 · Globe view (2026-11-26)

A "Globe" toggle beside the polar map renders the same data orthographically,
drag to rotate. Every pixel is inverse-projected (tested round trips; far side
hidden) and coloured from the exact 1° OVATION cell, a 0.25° land mask
rasterized once from our Natural Earth file (avoids clipping polygons across
the limb), and the computed terminator; the view line and place marker are
forward-projected with far-side breaks. While dragging it renders at ⅓
resolution for smoothness on phones. No WebGL, no new dependency.

## D-024 · Push hardening after code review (2026-11-26, supersedes parts of D-017)

A review of the push and on-demand code found storm-night failure modes:
- Delivery is now concurrent (32 workers, 4-min batch deadline inside the
  5-min tick and 1-h TTL); the store is written once per batch, not per send.
- Only permanent rejections count toward deletion (404/410 at once;
  400/403/413 after 3). 429, 5xx, network and context errors never count, so
  an outage on either side cannot wipe subscribers; a 429 stops the batch
  and the rest stay due for the next tick (backoff, §2.5).
- A corrupt or unreadable subscription store makes the service refuse to
  start instead of silently overwriting it.
- Re-subscribing with a new place or threshold resets the repeat window.
- Alerts include Kp only when its feed is fresh, with the reading's time.
- VAPID keys are validated at startup (ecdh rejects zero / out-of-range).
- Subscribe requires lat/lon (missing ≠ 0°).
- On-demand clouds use `timeformat=unixtime` (absolute times; a DST change
  inside the 78 h window can't shift hours); an all-invalid neighbourhood
  response is an error (cached 1 min), never an empty "ok" for 1 h.

## D-025 · Up to 5 alert places per browser (2026-11-26)

Subscriptions are keyed by endpoint + place (lat/lon), so one browser can
watch home, a cabin and a trip destination (max 5). Each place has its own
repeat window and notification tag (one place's alert doesn't replace
another's); storm-watch notices go once per browser; a 404/410 from the push
service removes every place of that browser; key rotation updates all of a
browser's places. Unsubscribe takes an optional lat/lon (one place) or none
(all). Existing single-place stores load unchanged.

## D-026 · Automatic interplanetary-shock detection (2026-11-26)

`physics.LatestShock` flags a possible fast-forward shock at L1 when, for
medians over 10 min after vs before a minute, speed rises ≥ 40 km/s AND
density ≥ ×1.3 AND total field ≥ ×1.3 (each side ≥ 5 measured samples) — the
standard simultaneous-compression signature, conservative to avoid noise.
Median windows create a plateau of qualifying minutes, so the onset is the
middle of the plateau of maximum jump (tested on a synthetic step: within
1 min; a speed-only change is rejected). Shown for 12 h as "possible shock,
automatic detection" with the ≈ arrival time at Earth; never pushed.
**Revisit:** false positives in real data → raise thresholds or add a
temperature-ratio criterion.

## D-027 · Stay on Open-Meteo; outdoor conditions; "Tonight's call" (2026-11-26)

Maintainer chose to keep Open-Meteo. An optional `OPEN_METEO_API_KEY` moves
requests to the customer endpoints (and raises the local rate limit); the
key is only appended server-side and transport errors are replaced by a
generic message, so it never reaches clients, logs or `/v1/health` (tested).
The cloud request now also asks for temperature, feels-like, wind, gusts,
precipitation probability and visibility — same call, no extra budget —
each range-checked and null when missing (never substituted).

"Tonight's call" (go / maybe / stay) is a fixed, tested rule set over values
already on the page: live verdict (overrides), darkness, NOAA's best Kp
tonight vs the Kp needed here, mean cloud while dark (≥ 85% → stay), Moon.
It adds no new estimate; every reason quotes its inputs. **Revisit:** if
users report the call disagrees with what they saw, log inputs per call and
tune thresholds — never by adding a hidden score.

## D-028 · Hour strip and "where to look" compass (2026-11-26)

Both only re-present values already computed; neither adds an estimate.
- **Hour strip** (`lib/hourly.ts`): Sun elevation per hour from the TS port of
  `aurora/sun.go`, NOAA's per-place 3-hour bin, Open-Meteo weather. "Best" =
  highest NOAA level while dark → fewest clouds → earliest; tonight's call
  quotes the same hour so the two can't disagree.
- **Compass** (`lib/compass.ts`): bearing to the nearest OVATION cell ≥ 10%
  (or, if none, the dipole geomagnetic pole) and the elevation of a 250 km
  curtain top at that distance — "below your horizon" is said explicitly.
  Live heading from `webkitCompassHeading` (iOS, permission on tap) or
  `deviceorientationabsolute` (Android), circular low-pass. Phone compasses
  are magnetic and often ≥ 15° off, so the target is a ±22.5° wedge and the
  UI says so. No magnetic-declination model (WMM) yet.
  **Revisit:** if users rely on it for precise pointing, add WMM declination.

## D-029 · Share cards and word-of-mouth growth (2026-11-26)

No paid promotion: growth has to come from people sharing what they see.
- **Cards** (`/card/{place|space|cme|now}?f=og|square|story`, `lib/cards.tsx`
  + `lib/cardData.ts`): drawn per request with next/og from our own API,
  reusing the page's tested rules (tonight's call, hourly, verdicts), so a
  card can never say something the page doesn't. Each states its data time
  and sources; missing feeds show as missing; a card whose data is
  unavailable returns 503 rather than a guess. Story 1080×1920 (status
  posts), square 1080×1080 (feeds), wide 1200×630 (link previews). Cached
  public 2–5 min; the share sheet buckets requests per minute so a storm-night
  spike hits the CDN, not the origin. Only bundled fonts are used (a missing
  glyph made next/og fetch fonts from the internet — removed).
- **Share sheet** (`components/ShareSheet.tsx`): native `<dialog>`; "Share
  image" sends the PNG through the OS share sheet (Web Share Level 2), plus
  download, copy link/caption and platform links opened by the user. We call
  no third-party API.
- **Any place is shareable**: `/at/<lat>/<lon>?n=` (whole degrees, ~100 km,
  `noindex`), with its own og:image.
- **Domain-agnostic links**: snippets and calendar links use the browser's
  origin; route handlers (feed, calendar, cards) use the request's Host —
  never X-Forwarded-Host, which isn't in CDN cache keys (poisoning). Static
  pages' og:image and build-time files still need `SITE_URL`.
**Revisit:** measure which card/format is shared (privacy-preserving counts
only) before adding more card types.

## D-030 · HTML validity guard; overlays are evidence (2026-11-26)

A share button placed inside a `<p>` put its `<dialog>` (with div/h2/p)
inside the paragraph: 9 React dev errors and a hydration failure on every
city page. `next build` and `tsc` can't see element nesting — React checks it
only at runtime in the browser — and the browser verification at the time
removed the Next dev overlay before screenshots, hiding the errors.
- `ShareSheet` now renders only its trigger `<button>` in place; the
  `<dialog>` is portalled to `<body>` and exists only while open, so no
  caller placement can create invalid nesting or a hydration mismatch.
- `lib/htmlRules.mjs` (unit-tested against the exact failing markup) +
  `make check-html`: fetches every sitemap page plus unlisted ones from a
  running server and fails on block elements in `<p>`, `<a>` in `<a>`,
  interactive content in `<button>`, and duplicate ids.
- Browser verification must read the dev overlay's issue count, never
  remove it. The sweep that did so found one more real bug: Watch mode threw
  "AudioContext is closed" when stopped right after starting (a discarded
  `resume()` promise); fixed, and no other discarded promises remain.
**Revisit:** if client-only markup grows, add a headless-browser pass to CI.

## D-031 · Data-driven motion (2026-11-28)

Motion must carry information or it isn't added; nothing moves on invented
data.
- **Solar-wind stream** (`components/SolarWindStream.tsx`): particle speed ∝
  measured km/s, count ∝ density, arrows = measured (By, Bz), Earth glow ∝
  Newell coupling, polar rings ∝ hemispheric power. A missing value draws
  nothing and says so; scaling is stated ("motion scaled to fit").
- **What-if Kp** (`lib/whatif.ts`, tested): the app's own rule of thumb
  (|Λ| ≥ 66.5 − 2·Kp) as a draggable/sweepable line + places in range,
  labelled hypothetical, next to NOAA's real Kp, with the rule's Kp-9 limit
  stated (extreme storms have been seen further).
- **Live values** (`components/LiveValue.tsx`): on a new reading the number
  eases old → new (0.7 s) with ▲/▼ for 4 s; at rest only real readings show.
- Everything: `prefers-reduced-motion` → still frames / no easing; canvases
  pause off-screen and in hidden tabs.
**Revisit:** battery reports on low-end phones → lower particle caps.

## D-032 · "I see aurora" visitor reports (2026-11-28)

**Maintainer-approved exception to CLAUDE.md §5** ("future layers are v2"):
requested explicitly after the conflict was raised. Word of mouth and social
proof ("people near you can see it") are what competitors' users value most
(Hello Aurora, Aurora Vision; docs/competitors.md).

Trust (§2) is protected by keeping reports apart from data: they never feed
the verdict, alerts, cards or forecasts, and every surface labels them
"unverified visitor reports". Data minimisation (§9): whole-degree cell, one
of four fixed intensities, time, sha256 of a random per-browser token — no
text, photos, accounts or IPs; deleted after 24 h; listed in the privacy page.
Abuse controls: reports from skies brighter than Sun −6° rejected; one
browser counts once per cell (newer report replaces older, 1 h); a browser
can't jump cells within 20 min; ≤ 60 reports per cell per hour; per-IP 6/min
(burst 3); JSON only, 4 KB, same-origin writes. Store flushes every 15 s
(atomic rename), so a storm-night burst is one write.
Surfaces: hero button with four big choices (and a share prompt after), "N
reports within 300 km in the last hour" line, map diamonds (shape ≠ place
marker) with a legend toggle, `/now` section. `SIGHTINGS_DISABLED=1` turns
it off.
**Revisit:** coordinated fake reports → require the model's view line to be
within reach of the cell before counting, or a proof-of-work on submit;
photo uploads only with moderation.

## D-033 · Information architecture and data presentation (2026-11-28)

Benchmarked against SpaceWeatherLive (category menus, one-metric cards with
gauges, plain-language status cards), NOAA's aurora dashboard (R/S/G tiles,
questions as section titles) and the aurora apps; design guidance from the
ui-ux-pro-max skill (≤ 5 bottom-nav items, deep links + working Back, bullet
charts for KPI-vs-range, SVG icons, "live" only when fresh, no hover-only).
- **Five categories, one view at a time** (`lib/views.ts`, tested): Tonight,
  Live map, Plan, Space weather (sub-tabs: Sun → Earth, The Sun, CMEs,
  Instruments), Forecast. Hash-addressed; pushState so Back works; old
  `#s-…` anchors rewrite to their new home. The 11.5k-px page is gone.
- **Tables → visuals, always with the number in text:** NOAA-style level
  tiles; one 3-day probability heat grid; notices as a typed timeline;
  forecaster text as cards with "past 24 h" collapsed; flares as a 7-day
  log-flux timeline (list fallback); active regions as risk-sorted cards
  linked to their disk markers; solar-wind/coupling/power readings as
  bullet charts (`components/Bullet.tsx`) with named bands (Bz diverging).
- **Explore cards** on Tonight: each category with a live headline value.
**Revisit:** if analytics show people bounce between Tonight and Plan, merge
the 3-night summary into Tonight.

## D-034 · Second presentation pass: Plan, CMEs, Instruments, icons (2026-11-28)

- **Icons:** one SVG set (`components/Icon.tsx`, Lucide-style geometry) replaces
  every emoji/glyph icon in the UI — consistent across platforms, themable
  (red night-vision mode), always beside a text label (aria-hidden).
- **Plan:** night cards' label/value list → stat tiles; the 4-week calendar is
  shaded and barred by each day's ranking score relative to the best day.
- **CMEs:** a launch → arrival timeline with the model's ±10 h window and a
  "now" marker; the 7-day table → a launch-time × speed chart (size = width,
  colour + text label = Earth impact), tap/keyboard detail, list fallback.
- **Instruments:** solar-wind charts share one crosshair (`syncKey`), south
  Bz is shaded (NOAA's "Bz shading"), every chart is keyboard-operable
  (←/→, Shift for bigger steps, Esc); Kp bars coloured by level (matching the
  Kp bullet scale) with G-labels on storm bars and tap/keyboard readout.

## D-035 · Tonight view hierarchy (2026-11-28)

The live verdict ("aurora possible overhead") and tonight's call ("stay in:
clouds") could sit next to each other with the reason (100 % cloud) 1,200 px
away. Now: sky → answer (headline, place line, reason) → **at a glance**
(cloud now, darkness, Moon, activity vs need — each rated good / so-so /
poor in words and colour) → call → hour strip → one action bar (I see
aurora, watch mode) → alerts (explanation folded) → details (where to look
first, Kp needed + nearest aurora, weather tiles, photo settings, a link to
Plan instead of a duplicate best-night block) → model provenance last.
Separate Darkness/Moon facts removed (the glance row carries them). The
call's "clearer skies … below" text now names where that section lives.

## D-036 · Live map view layout (2026-11-28)

The map's side column held one sentence, a seven-row key and fine print,
leaving most of it empty, while the live places sat as a chip wall below the
fold. Now the side column carries: summary tiles (strongest cell and where,
the view line's furthest dark reach, hemispheric power, visitor reports), a
one-line segmented colour scale with the other symbols on one row, then the
ranked live-places list (bars, level words, show-all) next to the map. The
toolbar is split into "view" and "tools" groups; the map column is sticky
on desktop. The list now sorts by the number it displays (max of overhead
and horizon), so ranks never contradict the percentages.

## D-037 · Plan view: one "best night" rule, best-bet banner (2026-11-28)

All three night cards could read "good chance" (Tromsø is always in range)
while two were 94–95 % cloud, and the ★ sat on the cloudiest night because
`bestNightIndex` ranked by activity then Kp only — unlike the hour strip,
which already breaks ties by clouds. The rule is now one, tested, everywhere
(planner ★, best-bet banner, Explore card, Tonight's link, city pages):
highest activity level → fewest clouds while dark (≥ 5 points apart; a night
without a cloud forecast never wins on clouds) → higher Kp. Plan opens with a
"best bet" banner: the night and window, a reason generated from the data
(activity across the nights, clearest sky with the comparison, dimmest
Moon), a 3-night cloud/Moon comparison, and the calendar actions (moved out
of the header). Cards whose activity is good but sky ≥ 75 % cloud show a
cloud warning beside the badge; the chart key is folded.

## D-038 · "Polar night" visual theme (2026-11-28)

The near-black + grey palette was generic and said nothing about the
subject. New palette, derived from the polar night sky (ui-ux-pro-max: night
indigo bases, low white emission, a few vivid accents used sparingly):
- **Base:** deep indigo-navy sky (#070b1d) with a vertical gradient and two
  faint, static aurora glows at the top — decorative only, never tied to
  data. Text off-white/blue-grey, not pure white (night glare).
- **Surfaces:** layered translucent panels (top-lit gradient, hairline
  highlight, soft depth shadow); glass header with an aurora hairline.
- **Meaningful accents:** oxygen green = good aurora; pink-red only for
  storms; amber for the Sun and warnings; sky blue for instruments/links;
  teal and violet for the upper aurora. Primary buttons use the aurora
  gradient with dark text.
- **One accent per category** for wayfinding: Tonight green, Live map teal,
  Plan violet, Space weather solar amber, Forecast sky blue (nav, section
  labels, sub-tabs, Explore cards, panels' top edge).
- **Contrast:** every text token ≥ 4.5:1 on every surface (worst 5.4:1,
  text-3 on the lightest panel point); button text 9–13:1. Night-vision red
  mode overrides every new token (no gradients, pure red on black).
- Share cards use the same palette.

## D-039 · "Aurora Observatory": a live, data-driven sky behind the dashboard (2026-12-02)

D-038's palette was still a static blue page; competitors win attention with
motion and atmosphere. The dashboard now sits on an animated canvas
(`web/components/Backdrop.tsx`) with one scene per category, so a newcomer sees
what the site is for before reading: **Sun → solar wind → Earth's aurora oval →
curtains over your horizon**.

- **Driven by real readings only (§2.1).** Curtain height, brightness and red
  (630 nm) tops and the oval on Earth's limb follow NOAA hemispheric auroral
  power for the viewer's hemisphere (`lib/backdrop.ts`, √(GW/150), tested).
  Solar-wind particles move at the measured speed, and their count follows
  the measured density. A missing feed means that element is not drawn. A
  caption pill names the value and its time (§2.3).
- **Glow follows the measured Kp:** `html[data-storm=quiet|active|storm]` shifts
  the accent (green → green/violet → magenta). Text always carries the level too.
- **Glass panels** with an aurora gradient edge, a cursor spotlight (mouse only)
  and a gradient headline. Display face **Space Grotesk** (variable, OFL-1.1,
  self-hosted via `@fontsource-variable/space-grotesk@5.3.0`, no font CDN).
  Body text stays Atkinson Hyperlegible.
- **Contrast:** the curtain is composited at a capped opacity (≤ 0.6). Every
  text element sits on ≥ 0.8-opaque glass (checked by a DOM audit across all
  8 views). Worst case, text-3 over the brightest storm curtain is ≈ 5.1:1.
- **Motion:** 30 fps, half resolution, paused when the tab is hidden; static
  under `prefers-reduced-motion`. A pause button meets WCAG 2.2.2, sets
  `data-motion=off` (also stops CSS shimmer) and is remembered. Off in red
  night-vision mode. `backdrop-filter` blur is desktop-only (> 720 px). Phones
  get more opaque glass instead, because blurring over a moving canvas is
  costly on mid-range Android.
- **Scope:** dashboard only. City and Learn pages keep the static gradient:
  long text reads better on a still page, and those pages must stay light for SEO.
- **Revisit when:** field data shows low-end devices dropping frames (then drop
  to 20 fps or static on `navigator.hardwareConcurrency <= 4`), or when city
  pages get a hero that could use a still render of the same scene.

## D-040 · "Mission Control" redesign: look and layout (2026-12-02)

Supersedes D-038's palette and D-039's visual treatment. The maintainer
rejected both as "simple blueish", chose the **Mission Control HUD** direction
from four options, and asked for the layout to change too.

- **Palette:** near-black console (#010306) with a faint cyan blueprint grid
  and scan lines. Instrument colours: cyan #00e5ff (instruments, links), green
  #39ff88 (go / aurora), amber #ffb000 (caution, the Sun), red-pink #ff3d6e
  (storm). Text tokens are cyan-white. Text-3 #7ba6b3 is ≈ 7:1 on a module.
  Tokens keep their names, so every component, the map and the globe (which
  read CSS variables) follow. Red night-vision mode overrides all of them.
- **Type:** Chakra Petch (squared display: headings, buttons, tabs) and
  JetBrains Mono Variable (telemetry, labels, figures). Both OFL-1.1 and
  self-hosted via `@fontsource`, pinned at 5.3.0. Space Grotesk removed. Body
  copy stays Atkinson Hyperlegible, because the mass audience reads paragraphs.
- **Modules:** corner brackets in the category colour (Tonight green, Map
  cyan, Plan violet, Space amber, Forecast blue), a "▸ NAME …… source · time"
  header strip, and SYS-nn section numbers (generated content with empty alt
  text, so screen readers skip it). Bracketed active tab, chamfered primary
  buttons, hazard-striped CME alert.
- **Tonight layout:** the sky panel is split into console modules on one grid:
  primary readout (new `VerdictRadar`: the arcs are OVATION's overhead and
  horizon probabilities, captioned with the model time; the sweep is
  decorative), tracking map, conditions, tonight's call with actions,
  panoramic model sky, hour timeline, facts. Phones keep the order answer →
  call → conditions.
- **Backdrop:** same data wiring as D-039 (auroral power, measured wind speed
  and density, captioned and pausable), redrawn as wireframe line art on a
  transparent canvas: horizon scope with aurora strands, a globe parked at the
  right edge with the auroral oval, a wireframe Sun streaming to Earth's bow
  shock.
- **Checked:** every text element on ≥ 0.8-opaque module background in all 8
  views (DOM audit), 60 fps on desktop, 390 px without horizontal scroll.
  Share cards use the same palette.

## D-041 · Tonight back to two columns; charts drawn at real pixel size; type one step up (2026-12-02)

**Context.** After D-040 the maintainer reported the page looked "too small" and "thin":
the three-column Tonight console squeezed the answer into a ~440 px column, shrank the
model sky to a 21:8 strip and left a ~700 px hole in the right column; meanwhile every
SVG chart used a fixed 720-wide viewBox, so on a ~1370 px panel axis text and lines were
stretched ~1.9× (and shrunk ~½ on phones).

**Decision.**
- Tonight (≥1000 px) is a wide main column (readout with radar beside a full-size
  headline, the 16:9 model sky, tonight's call, hour timeline) beside the map and the
  conditions; facts span both. Phones keep the one-column reading order. No content
  was removed; the map is passed into SkyPanel as `side`.
- `useMeasuredWidth` (lib) sets each chart's viewBox width to its rendered width
  (snapped to 8 px), so chart text is a true 12 px and strokes a true 2 px everywhere.
  TimeSeries grows up to 1.25× taller on wide panels so traces aren't flattened.
- Type tokens up one step (body 15→16 px, small 13→14 px, smallest 12→13 px) and the
  HUD's fixed 10–11 px labels up 1 px.

**Revisit when.** A chart needs a fixed aspect ratio (e.g. exported images) — those
should pass an explicit width rather than measure.

**Amendment (same day).** The maintainer wanted text *smaller*, not larger: the type
step-up above is reverted and the scale goes one step below the D-040 sizes (desktop
body 14 px, small 12 px, smallest 11 px; headline ≈ 24–34 px; tabs/buttons 12 px).
Phones (≤ 600 px) keep 15 px body text for outdoor night reading (§1). Chart text is
11 px at true size. The layout and real-pixel chart changes stand.

**Amendment 2 (same day).** Desktop type one more step down at the maintainer's request
(body 13 px, small 11.5 px, smallest stays 11 px; headline ≈ 22–30 px). Phones keep
15 px body. The readings strip's cells now align with the 1440 px page container
(band background still spans the screen).

## D-042 · Storm Live on Tonight, with a storm-size panel (2026-12-02)

**What.** CLAUDE.md §7 "storm mode" as a panel at the top of Tonight (replacing the
storm banner there). It turns on when (a) the NOAA 1-min Kp estimate is fresh and ≥ 5,
(b) a NASA WSA-Enlil Earth arrival is due within 72 h (or its ±10 h window is open)
*and* Enlil's own Kp estimate reaches 5 (a glancing Kp 2–4 hit doesn't count), or
(c) NOAA's 3-day forecast has G ≥ 1. Cells: arrival countdown with the ±10 h window,
Bz with a south/north bar, wind speed/density with L1→Earth delay, Kp 3-hour bins for
±24 h (observed / estimate / hollow = forecast), the furthest dark latitude with at
least a low OVATION chance, and visitor reports. Every cell carries its time and says
"unavailable" rather than guessing.

**Storm size (step one).** Kyoto quick-look Dst now and its 24 h low, classed
(−50 moderate, −100 intense, −250 severe), on bars beside four historic Dst minima
(lib/greatStorms.ts, shared with /learn/great-storms), plus the highest observed Kp in
SolarRadar's own record (Kp verification store, since tracking began). A "strongest
since <year>" ranking needs a historical archive (GFZ Kp or Kyoto Dst): a new source,
pending approval and a SOURCES.md entry.

**Preview.** `?storm=preview` shows the panel on a quiet day with the heading
"Preview · no storm right now (all values are live)", so it can be checked without
fabricating a storm.

**Revisit when.** A storm actually happens: check load (it adds one lazy
/v1/kp/verification call per visitor, cached slow) and whether the trigger fires too
eagerly on G1 watches.

## D-043 · Smarter alerts: clear skies only, quiet hours, evening heads-up (2026-12-02)

**What.** Three optional per-place settings on top of the threshold, all off by
default (old subscriptions behave exactly as before):
- *Clear skies only*: a due alert is held while Open-Meteo's forecast for that hour is
  over 50% total cloud; it stays due and is re-checked each 5-min tick. If the cloud
  forecast is unavailable the alert is **sent** with "Cloud forecast unavailable" —
  missing data never silences a storm.
- *Quiet hours*: no real-time alerts between two local hours (may wrap midnight).
  Local time = the place's IANA zone (validated with `time.LoadLocation`, else
  dropped), or solar time from longitude if none.
- *Evening heads-up*: once per local date during 17:00–17:59, if tonight's outlook
  (NOAA 3-day Kp forecast via the same `aurora.BuildOutlook` the site uses) reaches the
  place's threshold (good→likely, possible→possible, camera→low). Includes the best
  window in local time, Kp needed, mean cloud while dark, and a bright Moon. Needs a
  *fresh* Kp forecast; clear-only places skip a forecast-cloudy night.

**Cost.** The push service shares the API's Open-Meteo client (1 h cache per 1° cell,
daily budget), and only fetches a cell when an alert there is due or a heads-up is
being prepared. Stored per place: three option fields and a time-zone name (privacy
page updated).

**Revisit when.** Users ask for a different heads-up time, or the held-for-clouds
count (logged as `held_cloudy`) shows the 50% line is wrong for aurora watchers.

## D-044 · Camera helper promoted to a Tonight module (2026-12-02)

The existing starting-settings helper (lib/camera.ts, collapsed at the bottom of the
facts) becomes a visible "Photograph it" module beside the conditions. It adds
`shotPlan`: where to point (from the same look target as the compass, saying plainly
when the nearest aurora is below the horizon), whether a ≥ 30 %-lit Moon sits within
60° of that direction, shorter exposures (≤ 3 s) when Kp ≥ 5 or the aurora is bright,
white balance, and tonight's best hour. Settings stay labelled as starting points;
they're photography practice, not data.

## D-045 · GFZ Potsdam Kp archive for "strongest since …" (2026-12-02)

**Approved** by the maintainer (step two of D-042). **Source:** GFZ Helmholtz Centre
for Geosciences, `Kp_ap_Ap_SN_F107_since_1932.txt` — the producer of the official Kp,
CC BY 4.0 for Kp/ap/Ap (verified in the file header). Chosen over Kyoto's Dst archive:
one plain-text file covers 1932–yesterday with no scraping, a clear open licence, and
Kp is the scale the site already speaks. The file's sunspot column (CC BY-NC) is
dropped at parse time.

**How.** Ingest polls every 12 h (file changes daily; ~11 MB/day, well within polite
use), keeps per UT day {max Kp, Ap, definitive}, rejects truncated files (< 30,000
days). `GET /v1/storm/rank` (optional `?kp=`, in thirds) returns the most recent day
before the last 3 UT days whose max Kp reached the level, plus how many days ever did.
Storm Live ranks the *measured* Kp estimate during a storm; for one still coming it
ranks Enlil's Kp estimate or NOAA's G forecast and says "if … comes true". Recent
GFZ days are nowcasts and are labelled provisional.

**Limits.** Kp tops out at 9 in thirds, so the biggest storms tie (27 days at Kp 9
since 1932); Dst would separate them but needs a second archive. Revisit if users
ask for "biggest since" at Kp 9.

## D-046 · Place header: the place shown, beside your own location (2026-12-02)

Tonight, Plan and Live map (the views whose numbers depend on a place), city pages and
/at pages open with two cards: **Showing** — name, state/region and country (search
results now keep Open-Meteo's admin1 + country), coordinates, time zone and how it was
chosen (search, quick pick, city page, shared link, your location) — and **Your
location**, kept separately in the browser (`sr.home`, whole degrees) so you can flip
between a searched city and home without re-asking for location. Static pages read it
client-side; "Use my location" there opens the dashboard with `?locate=1`.

**Naming "use my location".** Done on the device: nearest of our 122 listed places
within 150 km ("Near Tromsø"), else "Your location" with the device time-zone city as
a hint ("Kolkata time zone"). No reverse-geocoding service is called, so coordinates
never leave the browser for this. A real town/state name everywhere needs an offline
gazetteer (e.g. GeoNames, CC BY 4.0) — a new source, pending approval.

## D-047 · GeoNames for on-device location names (2026-12-02)

**Approved** by the maintainer. GeoNames `cities15000` + `admin1CodesASCII` +
`countryInfo` (CC BY 4.0, verified in the download readme) are compacted by
`web/scripts/build-places.mjs` into `public/geo/places-v1.json` (34,255 places, ~430 KB
gzipped, immutable cache) and committed — no run-time calls to GeoNames. The browser
loads our copy only after "Use my location" succeeds and picks the nearest town (a
bigger town within 15 km of the nearest wins, so suburbs read as the city; nothing
beyond 100 km), from the **unrounded** position on the device. Stored: the name,
"state, country" and the whole-degree position (D-006 unchanged). The place header
credits "names: GeoNames". Until the file arrives (or if it fails) the D-046 fallback
label stays.

## D-048 · City page layout (2026-12-02)

City pages were a 760 px column with two-thirds of a wide screen empty. Now: the
answer, tonight's call and hour strip on the left; a sticky "Right now in <city>"
panel (Kp needed, Kp now, darkness, Moon, best of 3 nights, provenance) on the right
≥ 1000 px; "How often" and the embed snippet side by side ≥ 900 px. Phones keep one
column in reading order.

## D-049 · Place switch beside the search box; one place line everywhere (2026-12-02)

Supersedes D-046's dashboard cards. The place now sits next to the search box as
"Ahmedabad · Gujarat, India · 23°N 73°E" (tagged MY LOCATION when it is the device's
location), with a "My location" chip beside it whenever a searched/picked place is
shown — one tap flips back without leaving the view (or asks for location if none is
saved). `lib/placeLabel.ts` formats the name everywhere: the switch, the Primary
readout (which now offers "show my location (Tromsø)" / "use my location" accordingly
instead of always re-asking), the conditions module, Plan's title and the map label.
All place-based panels already read the single `place` state, so they follow the
switch. City and /at pages keep their two cards (they have no search box).
On phones the switch takes its own row under the search box.

## D-050 · Background caption: says what it is, steps aside while scrolling (2026-12-02)

The fixed bottom-right caption of the live background read "LIVE DISPLAY" and sat on
top of content. It now reads "Background · aurora power 26 GW (north) · 12:23 UTC"
(or the solar-wind values on Space weather), is smaller (26 px pause button, 32 px on
phones), fades out while the page scrolls and returns ~1.2 s after scrolling stops
(stays put while it has keyboard focus; no transition under reduced motion), and the
page keeps 44 px of room at the end so it never covers the footer.

## D-051 · Audit fixes: trusted proxy header, VAPID subject, supported Go (2026-12-02)

- **Rate-limit key spoofing.** `TRUST_PROXY=1` used to trust `CF-Connecting-IP`
  first, which any client can send when the origin is reachable without Cloudflare —
  a fresh bucket per request on the write endpoints. Now explicit modes: `1`/`xff`
  trusts only `X-Forwarded-For` as rewritten by our Caddy; `cloudflare` trusts
  `CF-Connecting-IP` and must be paired with an origin firewall allowing only
  Cloudflare ranges (docs/storm-mode.md). Tested.
- **VAPID subject.** The JWT `sub` was SITE_URL; with an `http://` value Apple's push
  service rejects every alert and notification links open nowhere. New optional
  `VAPID_SUBJECT` (mailto:/https:), and the service logs a warning at startup when
  the subject or SITE_URL isn't usable.
- **Go toolchain.** Docker image and CI moved from Go 1.24 (out of security support)
  to 1.27. The ingest service has no third-party modules, so its exposure is the
  standard library: keep the toolchain current (Dependabot now watches the image).

## D-052 · Open-source governance and code standards (2026-12-02)

- **Merges:** only the maintainer (@AxatSachani). `.github/CODEOWNERS` makes them
  the required reviewer of every path; `.github/rulesets/main-protection.json` (import
  in GitHub → Settings → Rules) blocks deletion, force-push and direct pushes to `main`,
  requires a PR with code-owner approval, resolved threads, linear history, squash
  merges and green `ingest`, `web`, `secrets`, `govulncheck` checks. The admin role
  may bypass only through a PR, so the maintainer can merge their own PRs.
- **CI:** gofmt, vet, `go test -race`, govulncheck, Prettier check, typecheck, unit
  tests, `npm audit --omit=dev`, production build, the HTML check against that build
  with no data service (no NOAA polling from CI), gitleaks over full history;
  least-privilege token, cancel superseded runs, per-job timeouts. Dependabot weekly
  for npm, Actions, Docker and Go.
- **Style:** Prettier 3.10.1 pinned (printWidth 160, the prevailing width) applied
  once in a formatting-only commit listed in `.git-blame-ignore-revs`; gofmt for Go;
  `.editorconfig`.
- **Docs:** CONTRIBUTING rewritten (fork → branch → PR → review → maintainer
  squash-merge), SECURITY.md (private advisories), CODE_OF_CONDUCT.md, issue and PR
  templates. Removed docs/competitors.md (stale internal market notes).

**Revisit when:** a second maintainer joins (add them to CODEOWNERS and the bypass
list), or third-party Actions should be pinned to commit SHAs (recommended before
accepting outside PRs that run workflows).

## D-053 · No official hosted instance; no built-in domain (2026-12-22)

The maintainer is not running SolarRadar as a public website, so nothing in the
code or docs names one. Defaults now point at the local site:
- `SITE_URL` falls back to `http://localhost:3003` (Go alert links, Next metadata,
  robots/sitemap, calendar links). Anyone serving it publicly sets `SITE_URL`.
- Feed entry ids (`tag:` URIs) and calendar UIDs use the serving host, so each
  self-hosted copy has its own ids.
- The upstream `User-Agent` links to the GitHub repository, so providers can still
  find who is polling them.
- `docker-compose.yml` and the Caddyfile have no default domain: `SITE_DOMAIN` is
  required, so a self-hoster can't serve under someone else's name by accident.
- README: "Deploy" became "Self-host on a server (optional)"; new screenshots in
  `docs/images/` (live data for Tromsø, clean browser profile, no personal location).

**Revisit when:** someone runs an official public instance; then name it in the
README and set its `SITE_URL` in its own environment, not in code.
