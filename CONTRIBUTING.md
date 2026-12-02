# Contributing to SolarRadar

Thanks for helping! SolarRadar is open source (Apache-2.0). Anyone can fork it,
open issues and send pull requests. **Only the maintainer (@AxatSachani) can
approve and merge into `main`.**

Read [CLAUDE.md](CLAUDE.md) before you start. Its rules apply to every change,
whoever (or whatever) writes it. The ones that matter most:

1. **Never fabricate data.** No fallback values, no interpolation, no "last known"
   value shown without its time. Missing is `null` and the UI says "unavailable".
2. **Browsers never call NOAA, NASA or any third party.** Only the Go service in
   `ingest/` fetches upstream data; the site talks to our own API.
3. **Every value shows when it was measured** (and its source where relevant).
4. **New or changed data source → `SOURCES.md` in the same PR**, plus a real
   payload saved under `ingest/internal/parse/testdata/` and a parser test.
5. **Accessibility is a requirement:** colour is never the only way meaning is
   shown, contrast meets WCAG AA, and it works one-handed on a phone.
6. **Privacy:** locations are rounded to whole degrees before they leave the
   browser; no accounts, cookies or analytics; no secrets anywhere in the repo.

## How a change gets in

1. **Open or pick an issue first** for anything bigger than a typo, so we agree on
   the approach before you write code. Comment that you're taking it.
2. **Fork** the repository and create a branch from `main`:
   `feat/short-name`, `fix/short-name`, `docs/short-name` or `chore/short-name`.
3. **Make one focused change** (one vertical slice). Keep unrelated formatting or
   refactors out of it.
4. **Run the checks locally** (below). CI runs the same ones.
5. **Open a pull request** against `main` and fill in the template. Link the issue
   (`Closes #123`). Add screenshots for anything visual, at phone width too.
6. **Review:** the maintainer reviews every PR (CODEOWNERS). Push follow-up
   commits to the same branch; resolve every review thread.
7. **Merge:** when the checks are green and the review is approved, the maintainer
   squash-merges. Nobody else can merge, push to `main`, force-push or delete it.

### Commit messages

Short, imperative summary (≤ 72 characters), then a blank line and the *why* if it
isn't obvious. Optional prefix: `feat:`, `fix:`, `docs:`, `test:`, `chore:`,
`refactor:`. The PR is squash-merged, so its title becomes the commit on `main`:
make the title a good summary.

## Local setup and checks

Needs Go 1.27+ and Node 22.6+.

```sh
make dev                          # Go API on :8080 + site on http://localhost:3003
make test                         # go vet + go test, TypeScript typecheck + unit tests
cd web && npm run format:check    # Prettier (npm run format to fix)
gofmt -l ingest                   # must print nothing (gofmt -w ingest to fix)
make check-html                   # with the site running: invalid-HTML guard over every page
```

CI on every PR also runs `go test -race`, `govulncheck`, `npm audit`, a production
build, the HTML check and a secret scan (gitleaks). All of them must pass.

### Code style

- **Go:** `gofmt`, standard library first (the service has no third-party
  modules — adding one needs a reason in `DECISIONS.md`).
- **TypeScript/CSS:** Prettier with the repo config (`web/.prettierrc.json`).
  Pure logic goes in `web/lib/` with a `*.test.ts` next to it.
- **Dependencies:** exact versions only; every new dependency needs a
  `DECISIONS.md` entry explaining why.
- **API changes:** the Go response struct, `web/lib/types.ts` and `SPEC.md`
  change together in the same PR.
- **Decisions:** anything a future contributor would ask "why?" about gets a short
  entry in `DECISIONS.md` (append-only: supersede, don't rewrite).

## Good first issues

- **Chart accessibility:** a "view as table" toggle for the Kp and solar-wind charts.
- **Translations:** extract the verdict headlines and Tonight's call wording for i18n.
- **More city pages:** add aurora-relevant places to `web/lib/cities.ts`
  (rounded coordinates, IANA time zone).
- **Store tests:** more cases for `ingest/internal/store` (corrupt meta, partial writes).

## Reporting a wrong number

If SolarRadar disagrees with NOAA's own dashboards, open a **Wrong number** issue
with the time (UTC), the value we showed, the value NOAA showed, and a link.
Data-correctness bugs are the highest priority in this project.

## Security

Never report security problems in public issues — see [SECURITY.md](SECURITY.md).

## Code of conduct

Be kind. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

By contributing you agree that your contribution is licensed under the project's
[Apache License 2.0](LICENSE).
