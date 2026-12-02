// Package feeds owns everything about talking to upstream providers: which
// feeds exist, how often they are polled, conditional requests, backoff, and
// per-feed health. It is the ONLY package that knows upstream URLs (§3).
package feeds

import (
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"solarradar/ingest/internal/parse"
)

// ParseFunc turns a raw upstream body into a normalized Result.
type ParseFunc func(body []byte, h http.Header) (parse.Result, error)

func jsonParser(f func([]byte) (parse.Result, error)) ParseFunc {
	return func(b []byte, _ http.Header) (parse.Result, error) { return f(b) }
}

// Feed is one upstream source. Keep in sync with SOURCES.md.
type Feed struct {
	ID         string
	URL        string
	Cadence    time.Duration // how often we poll
	StaleAfter time.Duration // data age beyond which the UI warns
	Parse      ParseFunc
	Binary     bool // image payload (persisted with headers)
	// Timeout overrides the default request timeout (large movies).
	Timeout time.Duration
	// URLFunc, when set, builds the URL per poll (rolling date windows).
	URLFunc func(now time.Time) string
	// Header adds request headers (e.g. API keys). Secrets go here, NEVER in
	// the URL: URLs appear in Go's error strings, which reach /v1/health.
	Header http.Header
}

// RequestURL is the URL to poll at time now.
func (f Feed) RequestURL(now time.Time) string {
	if f.URLFunc != nil {
		return f.URLFunc(now)
	}
	return f.URL
}

const swpc = "https://services.swpc.noaa.gov"

// Registry returns every feed SolarRadar ingests, reading the optional
// NASA_API_KEY from the environment (DEMO_KEY otherwise; ample for our 8
// DONKI polls/day). SOURCES.md documents each feed.
func Registry() []Feed {
	return RegistryWith(strings.TrimSpace(os.Getenv("NASA_API_KEY")))
}

// RegistryWith is Registry with an explicit NASA API key ("" = DEMO_KEY).
func RegistryWith(nasaKey string) []Feed {
	if nasaKey == "" {
		nasaKey = "DEMO_KEY"
	}
	fs := []Feed{
		{ID: "kp_3h", URL: swpc + "/products/noaa-planetary-k-index.json", Cadence: 10 * time.Minute, StaleAfter: 9 * time.Hour, Parse: jsonParser(parse.ParseKp3h)},
		{ID: "kp_forecast", URL: swpc + "/products/noaa-planetary-k-index-forecast.json", Cadence: 30 * time.Minute, StaleAfter: 12 * time.Hour, Parse: jsonParser(parse.ParseKpForecast)},
		{ID: "kp_1m", URL: swpc + "/json/planetary_k_index_1m.json", Cadence: time.Minute, StaleAfter: 15 * time.Minute, Parse: jsonParser(parse.ParseKp1m)},
		{ID: "wind", URL: swpc + "/json/rtsw/rtsw_wind_1m.json", Cadence: 2 * time.Minute, StaleAfter: 15 * time.Minute, Parse: jsonParser(parse.ParseRTSWWind)},
		{ID: "mag", URL: swpc + "/json/rtsw/rtsw_mag_1m.json", Cadence: 2 * time.Minute, StaleAfter: 15 * time.Minute, Parse: jsonParser(parse.ParseRTSWMag)},
		{ID: "xrays", URL: swpc + "/json/goes/primary/xrays-1-day.json", Cadence: 5 * time.Minute, StaleAfter: 20 * time.Minute, Parse: jsonParser(parse.ParseXrays)},
		{ID: "flares", URL: swpc + "/json/goes/primary/xray-flares-latest.json", Cadence: 2 * time.Minute, StaleAfter: 20 * time.Minute, Parse: jsonParser(parse.ParseFlares)},
		{ID: "ovation", URL: swpc + "/json/ovation_aurora_latest.json", Cadence: 5 * time.Minute, StaleAfter: 30 * time.Minute, Parse: jsonParser(parse.ParseOvation)},
		{ID: "scales", URL: swpc + "/products/noaa-scales.json", Cadence: 5 * time.Minute, StaleAfter: time.Hour, Parse: jsonParser(parse.ParseScales)},
		{ID: "alerts", URL: swpc + "/products/alerts.json", Cadence: 5 * time.Minute, StaleAfter: time.Hour, Parse: jsonParser(parse.ParseAlerts)},

		// Second wave (D-013).
		{ID: "hemi_power", URL: swpc + "/text/aurora-nowcast-hemi-power.txt", Cadence: 5 * time.Minute, StaleAfter: 30 * time.Minute, Parse: jsonParser(parse.ParseHemiPower)},
		{ID: "dst", URL: swpc + "/products/kyoto-dst.json", Cadence: 30 * time.Minute, StaleAfter: 4 * time.Hour, Parse: jsonParser(parse.ParseKyotoDst)},
		// GFZ Potsdam Kp record since 1932 (D-045): ~5.5 MB, updated once a day
		// (~23:10 UTC with the previous UT day). A short file is a truncated
		// download and is rejected rather than ranking storms against part of it.
		{ID: "kp_archive", URL: "https://kp.gfz.de/app/files/Kp_ap_Ap_SN_F107_since_1932.txt", Cadence: 12 * time.Hour, StaleAfter: 72 * time.Hour, Timeout: 60 * time.Second, Parse: jsonParser(parseKpArchiveFull)},
		{ID: "protons", URL: swpc + "/json/goes/primary/integral-protons-1-day.json", Cadence: 5 * time.Minute, StaleAfter: 30 * time.Minute, Parse: jsonParser(parse.ParseProtons)},
		{ID: "regions", URL: swpc + "/json/solar_regions.json", Cadence: time.Hour, StaleAfter: 48 * time.Hour, Parse: jsonParser(parse.ParseSolarRegions)},
		{ID: "flares7", URL: swpc + "/json/goes/primary/xray-flares-7-day.json", Cadence: 10 * time.Minute, StaleAfter: time.Hour, Parse: jsonParser(parse.ParseFlares7Day)},
		{ID: "f107", URL: swpc + "/json/f107_cm_flux.json", Cadence: 6 * time.Hour, StaleAfter: 72 * time.Hour, Parse: jsonParser(parse.ParseF107)},
		{ID: "outlook27", URL: swpc + "/text/27-day-outlook.txt", Cadence: 6 * time.Hour, StaleAfter: 9 * 24 * time.Hour, Parse: jsonParser(parse.Parse27DayOutlook)},
		{ID: "geomag3", URL: swpc + "/text/3-day-geomag-forecast.txt", Cadence: 30 * time.Minute, StaleAfter: 30 * time.Hour, Parse: jsonParser(parse.ParseGeomag3Day)},
		{ID: "discussion", URL: swpc + "/text/discussion.txt", Cadence: 30 * time.Minute, StaleAfter: 30 * time.Hour, Parse: jsonParser(parse.ParseDiscussion)},
		// Data time = first frame, which is ~2 days BEFORE the model run (frames
		// span about −2…+5 days), so "stale" means no new run for ~2 days.
		{ID: "enlil", URL: swpc + "/products/animations/enlil.json", Cadence: time.Hour, StaleAfter: 96 * time.Hour, Parse: jsonParser(parse.ParseEnlilFrames)},
		{
			ID: "cme", Cadence: 3 * time.Hour, StaleAfter: 12 * time.Hour, Parse: jsonParser(parse.ParseDonkiCME),
			URL: "https://api.nasa.gov/DONKI/CME",
			URLFunc: func(now time.Time) string {
				return "https://api.nasa.gov/DONKI/CME?startDate=" + now.AddDate(0, 0, -7).Format("2006-01-02") +
					"&endDate=" + now.Format("2006-01-02")
			},
			Header: http.Header{"X-Api-Key": {nasaKey}},
		},
	}
	for _, b := range parse.SunBands {
		fs = append(fs, Feed{
			ID:         "sun_" + b.Band,
			URL:        "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_" + b.Band + ".jpg",
			Cadence:    15 * time.Minute,
			StaleAfter: 2 * time.Hour,
			Parse:      parse.ParseSunImage(b.Band),
			Binary:     true,
		})
	}
	for _, b := range parse.SunBands {
		fs = append(fs, Feed{
			ID:      "sunmovie_" + b.Band,
			URL:     "https://sdo.gsfc.nasa.gov/assets/img/latest/mpeg/latest_512_" + b.Band + ".mp4",
			Cadence: time.Hour,
			// SDO regenerates the 48 h movies only a few times a day (observed
			// 2026-11-26: Last-Modified 17:32 UTC, unchanged at 22:55), so a
			// few-hours-old movie is normal; flag only a missed day.
			StaleAfter: 26 * time.Hour,
			Parse:      parse.ParseSunMovie(b.Band),
			Binary:     true,
			Timeout:    5 * time.Minute, // up to ~12 MB
		})
	}
	return fs
}

// parseKpArchiveFull rejects a truncated archive (see parse.MinArchiveDays).
func parseKpArchiveFull(b []byte) (parse.Result, error) {
	res, err := parse.ParseKpArchive(b)
	if err != nil {
		return res, err
	}
	if res.Data.(parse.KpArchive).Truncated() {
		return parse.Result{}, fmt.Errorf("gfz kp archive: only %d days (truncated?)", len(res.Data.(parse.KpArchive).Days))
	}
	return res, nil
}
