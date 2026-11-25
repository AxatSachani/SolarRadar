.PHONY: dev ingest web test test-go test-web build fixtures-check

# Run both services locally (needs Go 1.22+ and Node 20.9+).
dev:
	@echo "API on :8080, site on http://localhost:3000"
	@$(MAKE) -j2 ingest web

ingest:
	cd ingest && DATA_DIR=./data LOG_LEVEL=info go run ./cmd/solarradar

web:
	cd web && npm install --no-audit --no-fund && INGEST_URL=http://localhost:8080 npm run dev

test: test-go test-web

test-go:
	cd ingest && go vet ./... && go test ./...

test-web:
	cd web && npm run typecheck && npm test

build:
	docker compose build
