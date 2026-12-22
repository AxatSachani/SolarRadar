# CLAUDE.md — SolarRadar

> This file is the contract for every coding session. Read it fully at the start
> of each session before writing or changing code. If a request conflicts with a
> rule here, stop and raise the conflict instead of silently working around it.

---

## 0. One-paragraph description (orient yourself)

SolarRadar is a **production-grade, open-source, live space-weather dashboard**
that anyone can run on their own computer or self-host (there is no official
hosted instance). It shows the current state of the Sun and near-Earth
space — solar wind, geomagnetic (Kp) activity, solar flares/CMEs, live Sun imagery —
and turns it into one thing ordinary people actually want: **"can I see the aurora
tonight from where I am, and should I get a push notification when I can?"** It is
built for real users at real scale (traffic spikes 50–100× during major geomagnetic
storms), not as a portfolio demo. Correctness of displayed data matters more than any
feature. We are at/near solar maximum, so large storms *will* happen during this
project's life and the site must stay up and correct when they do.

---

## 1. Who this is for (so you make the right trade-offs)

Two audiences, in priority order:

1. **Aurora watchers (the mass audience).** Mostly on phones, often outdoors at
   night, non-technical. They want a clear yes/no/maybe for their location, a
   simple reason, and an alert. Dark theme, large type, fast load, works on a
   weak mobile connection. This audience drives traffic, shares, and retention.
2. **Space-weather enthusiasts & learners.** Want real numbers — Bz, solar wind
   speed/density, Kp history, flare class, SDO imagery in multiple wavelengths.
   They validate our credibility; if our numbers are wrong, they will say so
   publicly. Never show them a fabricated or stale-without-warning value.

When a design choice helps one audience and hurts the other, favor audience #1 for
the default view and give audience #2 their depth one click deeper.

---

## 2. Non-negotiable rules (violations are bugs, even if the app "works")

These override convenience, speed, and anything the rest of this file implies.

1. **Never fabricate, synthesize, estimate, interpolate, or mock space-weather
   data as a runtime fallback.** If a feed is unavailable or stale, the UI must
   say so explicitly (e.g. "Solar wind data unavailable — last good reading 14 min
   ago"). A plausible fake Kp or aurora probability is the single worst thing this
   project can do; it destroys the only thing (trust) that makes it worth using.
   Mock data is allowed ONLY in tests, clearly named as fixtures.
2. **The browser never calls upstream providers (NOAA/NASA/etc.) directly.** All
   upstream fetching happens server-side on a schedule. Clients only ever talk to
   our own API/cache. This protects our provider relationships, lets us cache, and
   keeps keys/attribution controlled in one place.
3. **Every displayed value carries its data timestamp** (and, where relevant, the
   source). "Kp 6 · as of 14:00 UTC" — never a bare number.
4. **No secrets in the frontend, in the repo, or in logs.** All credentials come
   from server-side environment variables. `.env*` is gitignored from commit #1.
   Before any code is pushed to a public remote, a secret scan must pass.
5. **Respect every upstream rate limit and license.** Back off on HTTP 429/5xx with
   jitter. Honor each source's required attribution in the UI. Record each source's
   license and attribution string in `SOURCES.md` and keep it current. If you add,
   remove, or change a data source, you MUST update `SOURCES.md` in the same change.
6. **Honesty about uncertainty.** Aurora *forecasts* are probabilistic. Present them
   as probabilities/confidence, never as promises. Distinguish "observed/measured"
   from "forecast/modeled" everywhere both appear.
7. **Accessibility and mobile are requirements, not polish.** Color is never the only
   carrier of meaning (storm levels need text/icon too — many aurora chasers check in
   the dark and some are colorblind). Target WCAG AA contrast. The primary view must
   be usable one-handed on a mid-range Android phone over 3G/4G.

---

## 3. Architecture (the shape; implementations may vary)

```
            ┌─────────────────────────────────────────────┐
  Upstream  │ NOAA SWPC · NASA SDO · NASA DONKI · (future) │
  providers │ provider APIs — polled ONLY by the ingest    │
            └───────────────┬─────────────────────────────┘
                            │  scheduled poll + validate + normalize
                            ▼
            ┌─────────────────────────────────────────────┐
            │  INGEST / WORKER service                     │
            │  - one scheduler per feed (own cadence)      │
            │  - validate schema + sanity-check ranges     │
            │  - normalize to our internal model           │
            │  - write "latest good" + append history      │
            │  - mark feed health (fresh / stale / down)   │
            └───────────────┬─────────────────────────────┘
                            │ writes
                            ▼
            ┌─────────────────────────────────────────────┐
            │  STATE STORE                                 │
            │  - current snapshot (fast read)              │
            │  - rolling history (charts, trends)          │
            │  Start simple: SQLite/Postgres + in-mem/     │
            │  Redis cache. No premature distributed DB.   │
            └───────────────┬─────────────────────────────┘
                            │ reads
                            ▼
            ┌─────────────────────────────────────────────┐
            │  API / WEB layer                             │
            │  - serves OUR normalized JSON only           │
            │  - static-renders city/explainer pages (SEO) │
            │  - generates OG share images                 │
            │  - push-subscription endpoints               │
            │  - sends alerts when thresholds cross        │
            └───────────────┬─────────────────────────────┘
                            │ HTTP(S)/JSON + Web Push
                            ▼
            ┌─────────────────────────────────────────────┐
            │  CDN (Cloudflare)  →  CLIENTS (mobile-first) │
            │  caches tiles/images/static; shields origin  │
            │  during storm traffic spikes                 │
            └─────────────────────────────────────────────┘
```

Key properties this shape guarantees: upstream is hit once regardless of user count;
a provider outage degrades gracefully (we serve last-good + a staleness banner); the
origin survives a storm spike because the CDN absorbs reads; the ingest service is the
only component holding credentials and the only one that knows provider formats.

**Ingest ⇄ serve separation is mandatory.** They may be one deployable process at MVP,
but keep them as distinct modules/boundaries so ingest can later move to its own
worker/cron without a rewrite.

---

## 4. Language & stack policy (DECISION RULE — do not default to one language)

Pick the language **per service, by fit**, and justify the pick in `DECISIONS.md`.
Node.js is NOT the automatic choice. Guidance:

- **Ingest/worker service** (scheduled fetch, parse, validate, normalize, store):
  Go or Python are both strong here. **Go** for a single compact, low-memory,
  long-running daemon with great concurrency and trivial deployment (one binary) —
  good default for scale. **Python** if we lean on scientific/space-weather parsing
  or future ML (aurora nowcasting), where the ecosystem (numpy, astropy, aacgmv2)
  saves real work. Pick one and state why.
- **API/web/SEO/OG-images/push:** a TypeScript meta-framework (Next.js or similar) is
  a reasonable default because it gives SSR/SSG for SEO, API routes, and OG-image
  generation in one place, and the frontend must be TS anyway. Node here is a fit,
  not a reflex.
- **Frontend:** TypeScript, mobile-first, dark default. Charts via a lib that handles
  time-series well (D3 or recharts). Map rendering for the aurora oval via a
  lightweight map/canvas approach — do NOT pull in a paid map/token.
- **Rule:** choose the best tool for *now* AND for *when we scale*. If a choice is
  easy now but a known dead-end at scale, say so in `DECISIONS.md` and prefer the
  one that survives. Prefer boring, proven, well-documented tech over novel.
- Do not introduce a new language/framework/heavy dependency without recording the
  reason in `DECISIONS.md`. Minimize dependency count; each one is attack surface and
  maintenance load.

---

## 5. Data sources (authoritative list — see SOURCES.md for licenses/attribution)

Use ONLY these unless a change is explicitly approved and added to `SOURCES.md`.
Never invent endpoints; if unsure of a URL/field, fetch a sample and inspect it first.

- **NOAA SWPC** (`services.swpc.noaa.gov`): planetary Kp index (observed + forecast),
  real-time solar wind (RTSW: speed/density/Bz) from whichever L1 spacecraft NOAA
  marks active, GOES X-ray flux/flares, OVATION aurora forecast grid, official
  alerts/watches, NOAA G/S/R storm scales. Free, no key. Primary source.
- **NASA SDO** latest solar imagery (multiple wavelengths). Free. For the Sun view +
  48h animation. Respect hotlink/caching etiquette; cache server-side.
- **NASA DONKI** — deferred (see DECISIONS D-007). Endpoints were unreachable in
  Session 0; re-verify before building CME features on it.
- Future layers (aurora cameras, magnetometer networks, etc.) are v2 — do not add
  during MVP.

Exact URLs, cadences and quirks live in `SOURCES.md` — that file is authoritative.

For each source, before building on it: fetch a real response, save it as a test
fixture (`ingest/internal/parse/testdata/`), and write the parser against the real
shape. Formats DO change: the old `products/solar-wind/*.json` endpoints now 404, Kp
products switched from header-row arrays to JSON objects, and RTSW interleaves three
spacecraft (only `active == true` rows are valid — DECISIONS D-003). The fixtures +
parser tests are how we survive that.

---

## 6. Correctness, validation, testing

- **Sanity-bound every ingested value** against physically plausible ranges (e.g. Kp
  0–9; solar wind speed roughly 200–1000+ km/s; reject NaN/null/out-of-range by
  marking the feed unhealthy, never by substituting a guess).
- **Parser tests are mandatory** and run against saved real-payload fixtures. When a
  real payload breaks a parser in production, add that payload as a fixture before
  fixing — regression-first.
- **Feed health is a first-class concept**: every feed is fresh / stale / down, and
  that status is exposed in the API and reflected in the UI.
- Prefer a few high-value integration tests (ingest→store→API returns correct
  normalized value) over exhaustive unit trivia.
- There is a human verification step the agent cannot do: the maintainer cross-checks
  our numbers against NOAA's own dashboard and spaceweatherlive after any data-layer
  change. Leave the data layer easy to spot-check (a `/debug` or health JSON helps).

---

## 7. Growth features are product features (build them in, early)

These are not "marketing to do later." They are core and belong in the MVP window:

- **Location-aware aurora answer**: from browser geolocation (with consent) →
  clear verdict + confidence + short reason. The headline feature.
- **City pages, statically generated** (`/aurora/<city>`): a few hundred
  aurora-relevant cities, each a real page with tonight's odds for that place. This
  is the SEO surface that captures "northern lights <city> tonight" searches.
- **Concept explainer pages** ("What is the Kp index", "What Bz means"): static,
  rank in search, convert searchers into users.
- **Web Push alerts**: "notify me when aurora may be visible at my location."
  Free retention channel; the reason users come back. Store subscriptions keyed to a
  location + threshold; the API sends when a crossing occurs.
- **OpenGraph share images per page**, auto-generated, showing the live verdict
  ("Aurora tonight: HIGH · Kp 6.7 · SolarRadar"). Every shared link markets the site.
- **Storm mode**: a pre-built high-traffic "major storm live" view/template, plus
  CDN caching tuned so a 100× spike costs ~nothing and never takes the origin down.

If asked to build a feature that would be pointless without one of the above (e.g. an
aurora verdict with no shareable image), flag it and propose building them together.

---

## 8. Scale, cost, and operational posture

- Design so **upstream load is independent of user count** (§3). One ingest, many
  readers behind a CDN.
- Start on the cheapest viable footprint (single small VPS, or a free-tier
  host) and let real traffic justify each upgrade. Do NOT pre-build Kafka, k8s,
  microservices, or a distributed DB. Write `DECISIONS.md` notes on *when* each
  upgrade is warranted (named trigger: concurrent users, bandwidth, write volume).
- Identify the real first cost wall in `DECISIONS.md` as it becomes visible (likely
  CDN bandwidth on storm nights or push fan-out), with the cheapest mitigation.
- Everything should be reproducible: one command to run locally, one documented path
  to deploy. Secrets via env only. Health endpoint for uptime monitoring.

---

## 9. Security & privacy

- Server-side secrets only; rotate if ever exposed; scan before public push.
- Collect the minimum: push subscriptions and a coarse location/threshold, nothing
  more. No accounts at MVP. A short privacy policy page is required before launch
  (EU visitors). Geolocation only with explicit user consent and a clear reason.
- Validate/sanitize all inputs to our own endpoints. Rate-limit write/subscribe
  endpoints. Set sensible security headers.

---

## 10. Repo conventions & working agreements

- Maintain these docs and keep them honest:
  - `CLAUDE.md` (this file) — rules.
  - `SOURCES.md` — every data source, URL, license, attribution, rate limit, cadence.
  - `DECISIONS.md` — architecture/stack/scale decisions with the *why* and the
    *when-to-revisit trigger*. Append-only log; don't rewrite history, supersede it.
  - `SPEC.md` — data models + current slice plan.
  - `README.md` — leads with a screenshot/GIF; self-host steps; what's real.
- **Work in small vertical slices**, one feature per session, each end-to-end
  (fetch→store→API→UI→runs locally). Commit after each working slice. Branch before
  risky changes; when a session goes sideways, revert rather than pile on fixes.
- Before adding new work, run the app and fix what's already broken.
- Open-source hygiene: license file (Apache-2.0 preferred for the patent grant),
  a couple of seeded `good-first-issue`s, contribution notes.
- Choose honesty over momentum: if you are guessing about a data format, an endpoint,
  or a provider's terms, say so and fetch/verify rather than proceeding on a guess.

---

## 11. Where things are and how to run them

- Repo map, API contract, verdict thresholds and the slice plan: `SPEC.md`.
- `make dev` runs everything locally (Go API :8080 + site :3000); `make test` runs
  all tests (Go vet + tests, TS typecheck + unit tests). Both must work at the end
  of every session.
- Go response structs and `web/lib/types.ts` must change together.

---

## 12. Session startup checklist (do this each session)

1. Re-read this file and `SPEC.md`.
2. State which slice you're working on and its end-to-end definition of done.
3. Confirm you are using only §5 data sources and the §2 rules apply.
4. Record any new decision in `DECISIONS.md`; update `SOURCES.md` if sources changed.
5. End the session with the app running and the slice committed, or a clean revert.
