package api

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

// fixtureNow is just after the fixtures were captured.
var fixtureNow = time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)

var fixtureFiles = map[string]string{
	"kp_3h": "kp_3h.json", "kp_forecast": "kp_forecast.json", "kp_1m": "kp_1m.json",
	"wind": "rtsw_wind.json", "mag": "rtsw_mag.json", "xrays": "xrays.json",
	"flares": "xray_flares_latest.json", "ovation": "ovation.json",
	"scales": "scales.json", "alerts": "alerts.json",
	"hemi_power": "hemi_power.txt", "dst": "kyoto_dst.json", "protons": "protons_1day.json",
	"regions": "solar_regions.json", "flares7": "xray_flares_7day.json", "f107": "f107.json",
	"outlook27": "outlook_27day.txt", "discussion": "discussion.txt", "cme": "donki_cme.json",
	"enlil": "enlil_frames.json", "geomag3": "geomag_3day.txt",
}

// newTestServer loads the real fixtures through the real parsers into a hub.
// skip lists feeds to leave empty (simulating "never got data").
func newTestServer(t *testing.T, skip ...string) http.Handler {
	t.Helper()
	hub := feeds.NewHub(feeds.Registry())
	skipped := map[string]bool{}
	for _, s := range skip {
		skipped[s] = true
	}
	for id, file := range fixtureFiles {
		if skipped[id] {
			continue
		}
		b, err := os.ReadFile(filepath.Join("..", "parse", "testdata", file))
		if err != nil {
			t.Fatal(err)
		}
		st := hub.State(id)
		res, err := st.Feed.Parse(b, http.Header{})
		if err != nil {
			t.Fatalf("%s: %v", id, err)
		}
		st.Set(res, fixtureNow)
	}
	s := &Server{Hub: hub, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Now: func() time.Time { return fixtureNow }, Version: "test"}
	return s.Handler()
}

func get(t *testing.T, h http.Handler, path string, into any) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	if into != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), into); err != nil {
			t.Fatalf("%s: bad JSON: %v\n%s", path, err, rec.Body.String())
		}
	}
	return rec
}

func TestNowEndToEndFromRealFixtures(t *testing.T) {
	h := newTestServer(t)
	var now nowResponse
	rec := get(t, h, "/v1/now", &now)
	if rec.Code != 200 || !strings.Contains(rec.Header().Get("Cache-Control"), "s-maxage") {
		t.Fatalf("code=%d cache=%q", rec.Code, rec.Header().Get("Cache-Control"))
	}
	if now.Kp.Latest == nil || now.Kp.Latest.Kp != 0.67 || now.Kp.Status != feeds.Fresh {
		t.Errorf("kp = %+v", now.Kp)
	}
	if now.SolarWind.Speed == nil || *now.SolarWind.Speed != 381.0 || now.SolarWind.Spacecraft != "SWFO-L1" {
		t.Errorf("solar wind = %+v", now.SolarWind)
	}
	if now.SolarWind.PlasmaTime == nil {
		t.Errorf("every value needs its timestamp")
	}
	if now.Xray.Class != "B2.5" {
		t.Errorf("xray class = %q", now.Xray.Class)
	}
	// Outlook: the fixture forecasts G1-level Kp (>= 5) within the next 24 h?
	// It predicts a G1 bin on Nov 26; max24h must be a non-observed bin ahead of now.
	if now.KpOutlook.Max24h == nil || now.KpOutlook.Max24h.Kind == parse.KpObserved {
		t.Errorf("outlook = %+v", now.KpOutlook.Max24h)
	}
	if len(now.Alerts.Items) == 0 || now.Alerts.Items[0].Kind != "WATCH" {
		t.Errorf("alerts = %+v", now.Alerts.Items)
	}
	if len(now.Attribution) == 0 {
		t.Errorf("attribution missing")
	}
	if now.Aurora.DataTime == nil {
		t.Errorf("aurora model health missing from /v1/now: %+v", now.Aurora)
	}
}

func TestMissingFeedIsNullAndDownNeverFabricated(t *testing.T) {
	h := newTestServer(t, "wind", "kp_3h", "ovation")
	var now nowResponse
	get(t, h, "/v1/now", &now)
	if now.SolarWind.Speed != nil || now.SolarWind.Plasma.Status != feeds.Down {
		t.Errorf("missing plasma feed must yield null speed + status down, got %+v", now.SolarWind)
	}
	if now.Kp.Latest != nil || now.Kp.Status != feeds.Down {
		t.Errorf("missing kp feed must yield null + down, got %+v", now.Kp)
	}
	if now.Aurora.Status != feeds.Down || now.Aurora.DataTime != nil {
		t.Errorf("missing ovation feed must report down with no time, got %+v", now.Aurora)
	}
	// Mag is still present and must still be reported.
	if now.SolarWind.BzGSM == nil {
		t.Errorf("mag data lost when plasma is down")
	}
}

func TestAuroraPointValidatesAndRounds(t *testing.T) {
	h := newTestServer(t)
	for _, bad := range []string{"", "lat=95&lon=10", "lat=abc&lon=10", "lat=10&lon=999", "lat=NaN&lon=0"} {
		if rec := get(t, h, "/v1/aurora/point?"+bad, nil); rec.Code != 400 {
			t.Errorf("%q: code %d, want 400", bad, rec.Code)
		}
	}
	var out struct {
		Status  feeds.Status `json:"status"`
		Verdict *struct {
			Lat   int    `json:"lat"`
			Lon   int    `json:"lon"`
			Basis string `json:"basis"`
		} `json:"verdict"`
	}
	get(t, h, "/v1/aurora/point?lat=64.84&lon=-147.72", &out)
	if out.Verdict == nil || out.Verdict.Lat != 65 || out.Verdict.Lon != -148 || out.Verdict.Basis != "modeled" {
		t.Errorf("verdict = %+v", out.Verdict)
	}
	get(t, h, "/v1/aurora/point?lat=10&lon=270", &out)
	if out.Verdict.Lon != -90 {
		t.Errorf("0..360 longitude not normalized: %d", out.Verdict.Lon)
	}
}

func TestAuroraPointDownGivesNoVerdict(t *testing.T) {
	h := newTestServer(t, "ovation")
	var out struct {
		Status  feeds.Status    `json:"status"`
		Verdict json.RawMessage `json:"verdict"`
	}
	get(t, h, "/v1/aurora/point?lat=65&lon=-148", &out)
	if out.Status != feeds.Down || string(out.Verdict) != "null" {
		t.Errorf("down feed must give no verdict: %+v %s", out.Status, out.Verdict)
	}
}

func TestSolarWindSeriesSingleSpacecraft(t *testing.T) {
	h := newTestServer(t)
	var out struct {
		Spacecraft []string  `json:"spacecraft"`
		Points     []windRow `json:"points"`
	}
	get(t, h, "/v1/solarwind?hours=6", &out)
	if len(out.Spacecraft) != 1 || out.Spacecraft[0] != "SWFO-L1" {
		t.Errorf("spacecraft = %v", out.Spacecraft)
	}
	for i := 1; i < len(out.Points); i++ {
		if !out.Points[i].Time.After(out.Points[i-1].Time) {
			t.Fatal("series not ascending / duplicated minutes")
		}
	}
}

func TestReadOnlyAndHeaders(t *testing.T) {
	h := newTestServer(t)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/now", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST should be rejected, got %d", rec.Code)
	}
	rec = get(t, h, "/v1/health", nil)
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("headers = %v", rec.Header())
	}
	if rec := get(t, h, "/v1/sun/../../etc/passwd", nil); rec.Code == 200 {
		t.Errorf("path traversal returned 200")
	}
}
