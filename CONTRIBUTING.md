# Contributing to SolarRadar

Thanks for helping. Read [CLAUDE.md](CLAUDE.md) first: its rules apply to every
change, whoever (or whatever) writes it. The short version:

1. **Never fabricate data.** No fallback values, no interpolation, no "last known"
   shown without its timestamp. Missing is `null` and the UI says so.
2. **Browsers never call NOAA/NASA.** Only the Go ingest service talks upstream.
3. **Every value shows when it was measured.**
4. **New or changed data source → update `SOURCES.md` in the same PR**, with a real
   payload saved under `ingest/internal/parse/testdata/` and a parser test.
5. **Accessibility:** never rely on color alone; keep WCAG AA contrast in both themes.

## Workflow

```sh
make test      # must pass
make dev       # check your change end to end in the browser
```

Keep PRs to one vertical slice. If you change an API response in Go, update
`web/lib/types.ts` and `SPEC.md` in the same PR.

## Good first issues

- **Add cities** to `web/lib/places.ts` (whole-degree coordinates, aurora-relevant
  latitudes). Groundwork for the `/aurora/[city]` pages in SPEC slice 4.
- **Store tests** for `ingest/internal/store` (atomic write, corrupt meta handling).
- **Translations** of the verdict headlines once i18n lands.
- **Chart accessibility:** a "view as table" toggle for the Kp and solar wind charts.

## Reporting a wrong number

If SolarRadar disagrees with NOAA's own dashboards, open an issue with the time
(UTC), the value we showed, the value NOAA showed, and a link. Data correctness
bugs are the highest priority in this project.
