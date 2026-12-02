## What and why

<!-- One vertical slice per PR. Link the issue: "Closes #123". -->

## How I checked it

- [ ] `make test` passes (Go vet + tests, TypeScript typecheck + unit tests)
- [ ] `cd web && npm run format:check` passes (and `gofmt -l ingest` prints nothing)
- [ ] Ran it locally (`make dev`) and looked at the change in the browser, phone width included
- [ ] Screenshots for UI changes (before / after)

## Project rules (CLAUDE.md §2) — tick what applies

- [ ] No fabricated, interpolated or placeholder data; missing values show as unavailable
- [ ] Every new value shows its data time (and source where relevant)
- [ ] The browser still only calls our own API (no direct NOAA/NASA/third-party calls)
- [ ] New or changed data source: `SOURCES.md` updated, real payload in `ingest/internal/parse/testdata/`, parser test added
- [ ] API response changed: Go struct, `web/lib/types.ts` and `SPEC.md` updated together
- [ ] Decision worth remembering: entry added to `DECISIONS.md`
- [ ] Colour is not the only carrier of meaning; contrast still WCAG AA
- [ ] No secrets, tokens, personal data or real user locations in code, fixtures, logs or screenshots
