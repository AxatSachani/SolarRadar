// Package feeds owns everything about talking to upstream providers: which
// feeds exist, how often they are polled, conditional requests, backoff, and
// per-feed health. It is the ONLY package that knows upstream URLs (§3).
package feeds

import (
	"net/http"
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
}

const swpc = "https://services.swpc.noaa.gov"

// Registry returns every feed SolarRadar ingests. SOURCES.md documents each.
func Registry() []Feed {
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
	return fs
}
