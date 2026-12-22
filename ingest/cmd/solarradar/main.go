// Command solarradar runs the ingest workers and the read-only JSON API in one
// process. Ingest and API are separate packages (CLAUDE.md §3) so ingest can
// move to its own process later without a rewrite.
//
// Configuration is environment-only (see .env.example):
//
//	PORT             API listen port (default 8080)
//	DATA_DIR         where last-good payloads are persisted (default ./data)
//	ALLOWED_ORIGINS  comma-separated CORS origins (default none; same-origin via proxy)
//	TRUST_PROXY      "1" when behind our own reverse proxy/CDN (enables X-Forwarded-For)
//	LOG_LEVEL        debug | info | warn | error (default info)
//	NASA_API_KEY     api.nasa.gov key for DONKI (default DEMO_KEY; sent as a header, never logged)
//	SITE_URL         public origin used in alert links (default http://localhost:3003)
//	VAPID_PRIVATE_KEY base64url P-256 scalar for Web Push (default: generated once into DATA_DIR/push)
//	VAPID_SUBJECT    contact push services may use: mailto:you@example.org or an https URL (default SITE_URL)
//	PUSH_DISABLED    "1" to turn alerts off
//	SIGHTINGS_DISABLED "1" to turn off "I see aurora" reports
//	OPEN_METEO_API_KEY      Open-Meteo commercial key (uses customer endpoints); unset = free API
//	OPEN_METEO_DAILY_BUDGET upstream calls per UTC day (default 8000 free / as set with a key)
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"solarradar/ingest/internal/api"
	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/history"
	"solarradar/ingest/internal/ondemand"
	"solarradar/ingest/internal/push"
	"solarradar/ingest/internal/sightings"
	"solarradar/ingest/internal/store"
	"solarradar/ingest/internal/verify"
)

// version is set at build time: -ldflags "-X main.version=..."
var version = "dev"

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func envInt(key string, def int) int {
	if v, err := strconv.Atoi(env(key, "")); err == nil && v > 0 {
		return v
	}
	return def
}

func main() {
	var level slog.Level
	if err := level.UnmarshalText([]byte(env("LOG_LEVEL", "info"))); err != nil {
		level = slog.LevelInfo
	}
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level}))

	st, err := store.New(env("DATA_DIR", "./data"))
	if err != nil {
		log.Error("store init failed", "err", err)
		os.Exit(1)
	}

	hub := feeds.NewHub(feeds.Registry())
	ua := "SolarRadar/" + version + " (+https://github.com/AxatSachani/solar-radar)"
	runner := feeds.NewRunner(hub, st, ua, log)
	runner.LoadPersisted()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	runner.Start(ctx)

	// One weather client (cache + daily budget) shared by the API and alerts.
	weather := ondemand.New(ua).WithCommercialKey(os.Getenv("OPEN_METEO_API_KEY"), envInt("OPEN_METEO_DAILY_BUDGET", 0))

	var pushSvc *push.Service
	if env("PUSH_DISABLED", "") != "1" {
		ps, err := push.NewService(filepath.Join(env("DATA_DIR", "./data"), "push"), hub, log, env("SITE_URL", "http://localhost:3003"), os.Getenv("VAPID_PRIVATE_KEY"))
		if err != nil {
			log.Error("push init failed; alerts disabled", "err", err)
		} else {
			pushSvc = ps
			ps.Clouds = weather.Clouds
			if sub := os.Getenv("VAPID_SUBJECT"); sub != "" {
				ps.VAPID.Subject = sub
			}
			// Apple's push service rejects a VAPID subject that isn't mailto: or
			// https:, and http://localhost alert links can't open on a phone.
			if !push.SubjectOK(ps.VAPID.Subject) {
				log.Warn("push: VAPID subject must be mailto: or https:// — Safari/iOS alerts will be rejected; set SITE_URL to the public https address or VAPID_SUBJECT", "subject", ps.VAPID.Subject)
			}
			if !strings.HasPrefix(ps.Site, "https://") {
				log.Warn("push: SITE_URL is not https; links in alerts will not open on phones", "site", ps.Site)
			}
			go ps.Run(ctx)
			log.Info("push alerts enabled", "subscriptions", ps.Count())
		}
	}

	hist := history.New(hub, filepath.Join(env("DATA_DIR", "./data"), "history_ovation.json"))
	go hist.Run(ctx)
	ver := verify.New(hub, filepath.Join(env("DATA_DIR", "./data"), "kp_verification.json"))
	go ver.Run(ctx)
	var seen *sightings.Store
	if env("SIGHTINGS_DISABLED", "") != "1" {
		seen = sightings.New(filepath.Join(env("DATA_DIR", "./data"), "sightings.json"), time.Now())
		go seen.Run(ctx, 15*time.Second)
	}

	var origins []string
	for _, o := range strings.Split(env("ALLOWED_ORIGINS", ""), ",") {
		if o = strings.TrimSpace(o); o != "" {
			origins = append(origins, o)
		}
	}
	srv := &http.Server{
		Addr: ":" + env("PORT", "8080"),
		Handler: (&api.Server{
			Hub: hub, Log: log, AllowedOrigins: origins,
			TrustProxy: proxyMode(env("TRUST_PROXY", "")), Version: version,
			Weather: weather, Images: ondemand.NewNOAA(ua), Push: pushSvc, History: hist, Verify: ver, Sightings: seen,
		}).Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}

	go func() {
		log.Info("listening", "addr", srv.Addr, "version", version)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("server failed", "err", err)
			stop()
		}
	}()

	<-ctx.Done()
	log.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(shutdownCtx)
}

// proxyMode maps TRUST_PROXY to the header the rate limiter may trust:
// "1"/"xff" → X-Forwarded-For (behind our Caddy), "cloudflare" →
// CF-Connecting-IP (only with the origin firewalled to Cloudflare), else none.
func proxyMode(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "1", "xff", "true":
		return api.ProxyXFF
	case "cloudflare":
		return api.ProxyCloudflare
	}
	return ""
}
