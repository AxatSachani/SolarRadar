# Build a static Go binary, run it on a minimal non-root image.
FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
ARG VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/solarradar ./cmd/solarradar

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/solarradar /solarradar
ENV DATA_DIR=/data PORT=8080
VOLUME ["/data"]
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/solarradar"]
