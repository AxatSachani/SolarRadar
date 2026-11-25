# Build a static Go binary, run it on a minimal non-root image.
FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
ARG VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/solarradar ./cmd/solarradar
RUN mkdir -p /out/data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/solarradar /solarradar
# The data dir must belong to the runtime user (distroless nonroot = 65532):
# Docker initialises a new named volume from this directory, ownership
# included. Without it every write (persistence, push keys, history) fails.
# Existing root-owned volumes: docker run --rm -v <vol>:/data alpine chown -R 65532:65532 /data
COPY --from=build --chown=65532:65532 /out/data /data
ENV DATA_DIR=/data PORT=8080
VOLUME ["/data"]
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/solarradar"]
