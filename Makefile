WEB_PORT ?= 3003

.PHONY: dev check ingest web test test-go test-web build check-html

# Run both services locally. Needs Go 1.22+ and Node 22.6+.
dev: check
	@echo "API on :8080, site on http://localhost:$(WEB_PORT)"
	@$(MAKE) -j2 ingest web

# Fail fast with a clear message instead of a half-running app (scripts/check.mjs).
check:
	@node scripts/check.mjs $(WEB_PORT)

ingest:
	cd ingest && DATA_DIR=./data LOG_LEVEL=info go run ./cmd/solarradar

web:
	cd web && npm install --no-audit --no-fund && INGEST_URL=http://localhost:8080 PORT=$(WEB_PORT) npm run dev

test: test-go test-web

test-go:
	cd ingest && go vet ./... && go test ./...

test-web:
	cd web && npm run typecheck && npm test

build:
	docker compose build

# Invalid HTML nesting / duplicate ids on every page (needs `make dev` running).
# The build can't see these; React only reports them in the browser.
check-html:
	cd web && node scripts/check-html.mjs $(BASE)
