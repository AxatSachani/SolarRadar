package parse

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Fixtures in testdata/ are REAL NOAA payloads captured 2026-11-25 (RTSW and
// X-ray files trimmed to fewer rows, otherwise byte-for-byte). Expected values
// below were read directly out of those files.

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	return b
}

func mustTime(s string) time.Time {
	t, err := ParseTime(s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestParseTimeSpellings(t *testing.T) {
	want := time.Date(2026, 11, 25, 8, 33, 12, 430e6, time.UTC)
	for _, s := range []string{"2026-11-25 08:33:12.430", "2026-11-25T08:33:12.430"} {
		got, err := ParseTime(s)
		if err != nil || !got.Equal(want) {
			t.Errorf("ParseTime(%q) = %v, %v", s, got, err)
		}
	}
	got, _ := ParseTime("2026-11-25T17:48:00Z")
	if got.Location() != time.UTC {
		t.Errorf("zone suffix should normalize to UTC")
	}
	// No zone suffix must be read as UTC, never local time.
	got, _ = ParseTime("2026-11-25T12:00:00")
	if !got.Equal(time.Date(2026, 11, 25, 12, 0, 0, 0, time.UTC)) {
		t.Errorf("naive timestamp not treated as UTC: %v", got)
	}
}

func TestParseKp3h(t *testing.T) {
	r, err := ParseKp3h(fixture(t, "kp_3h.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(KpSeries)
	if len(s.Points) != 61 {
		t.Fatalf("points = %d, want 61", len(s.Points))
	}
	first, last := s.Points[0], s.Points[len(s.Points)-1]
	if !first.Time.Equal(mustTime("2026-11-18T00:00:00")) || first.Kp != 2.33 {
		t.Errorf("first = %+v", first)
	}
	if !last.Time.Equal(mustTime("2026-11-25T12:00:00")) || last.Kp != 0.67 {
		t.Errorf("last = %+v", last)
	}
	if !r.DataTime.Equal(last.Time) {
		t.Errorf("DataTime = %v", r.DataTime)
	}
}

func TestParseKpForecastKinds(t *testing.T) {
	r, err := ParseKpForecast(fixture(t, "kp_forecast.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(KpSeries)
	kinds := map[KpKind]int{}
	g1 := 0
	for _, p := range s.Points {
		kinds[p.Kind]++
		if p.NOAAScale == "G1" {
			g1++
		}
	}
	if kinds[KpObserved] == 0 || kinds[KpEstimated] == 0 || kinds[KpPredicted] == 0 {
		t.Errorf("expected all three kinds, got %v", kinds)
	}
	if g1 == 0 {
		t.Errorf("fixture contains a predicted G1 bin; parser lost it")
	}
	// DataTime must be the newest OBSERVED bin. The fixture (captured ~17:53 UTC)
	// labels the future 21:00 bin "estimated" — keying freshness off that would
	// make the feed look fresh hours into the future.
	if !r.DataTime.Equal(mustTime("2026-11-25T12:00:00")) {
		t.Errorf("DataTime = %v, want newest observed bin 12:00", r.DataTime)
	}
	if last := s.Points[len(s.Points)-1]; last.Kind != KpPredicted || last.Kp != 3.67 {
		t.Errorf("last = %+v", last)
	}
}

func TestParseKp1m(t *testing.T) {
	r, err := ParseKp1m(fixture(t, "kp_1m.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(KpSeries)
	if s.Points[0].Kp != 1.67 || s.Points[0].Kind != KpEstimated {
		t.Errorf("first = %+v", s.Points[0])
	}
}

func TestKpRejectsOutOfRangeInsteadOfGuessing(t *testing.T) {
	b := []byte(`[{"time_tag":"2026-11-25T00:00:00","Kp":2.0},{"time_tag":"2026-11-25T03:00:00","Kp":-9999},{"time_tag":"2026-11-25T06:00:00","Kp":null}]`)
	r, err := ParseKp3h(b)
	if err != nil {
		t.Fatal(err)
	}
	if n := len(r.Data.(KpSeries).Points); n != 1 || r.Rejected != 2 {
		t.Errorf("points=%d rejected=%d, want 1 and 2", n, r.Rejected)
	}
	// Newest VALID point is 00:00 — the bad rows must not advance freshness.
	if !r.DataTime.Equal(mustTime("2026-11-25T00:00:00")) {
		t.Errorf("DataTime advanced by invalid rows: %v", r.DataTime)
	}
	if _, err := ParseKp3h([]byte(`[{"time_tag":"2026-11-25T03:00:00","Kp":12}]`)); !errors.Is(err, ErrNoValidData) {
		t.Errorf("all-invalid payload should be ErrNoValidData, got %v", err)
	}
}

func TestRTSWUsesOnlyActiveSpacecraft(t *testing.T) {
	r, err := ParseRTSWWind(fixture(t, "rtsw_wind.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(WindSeries)
	for _, p := range s.Points {
		if p.Source != "SWFO-L1" {
			t.Fatalf("point from inactive spacecraft leaked in: %+v", p)
		}
	}
	// Fixture interleaves 3 spacecraft (240 rows) -> ~80 active rows.
	if n := len(s.Points); n < 60 || n > 100 {
		t.Errorf("active points = %d, expected ~80", n)
	}
	last := s.Points[len(s.Points)-1]
	if !last.Time.Equal(mustTime("2026-11-25T17:47:00")) || last.Speed == nil || *last.Speed != 381.0 || *last.Density != 2.91 {
		t.Errorf("newest active wind = %+v", last)
	}
	for i := 1; i < len(s.Points); i++ {
		if !s.Points[i].Time.After(s.Points[i-1].Time) {
			t.Fatalf("series not strictly ascending at %d", i)
		}
	}
}

func TestRTSWMag(t *testing.T) {
	r, err := ParseRTSWMag(fixture(t, "rtsw_mag.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(MagSeries)
	for _, p := range s.Points {
		if p.Source != "SWFO-L1" {
			t.Fatalf("inactive spacecraft leaked: %+v", p)
		}
	}
	// The newest ROW in the file is IMAP (inactive, Bz +3.77): it must be skipped.
	last := s.Points[len(s.Points)-1]
	if last.BzGSM != nil && *last.BzGSM == 3.77 {
		t.Errorf("newest point came from inactive IMAP row")
	}
	// Newest ACTIVE row (SOLAR1 17:47): bx -0.64, by 1.92, bz 2.88 GSM.
	if last.BxGSM == nil || *last.BxGSM != -0.64 || last.ByGSM == nil || *last.ByGSM != 1.92 || *last.BzGSM != 2.88 {
		t.Errorf("GSM components = %v %v %v", last.BxGSM, last.ByGSM, last.BzGSM)
	}
}

func TestRTSWNoActiveRowsIsDown(t *testing.T) {
	b := []byte(`[{"time_tag":"2026-11-25T17:47:00","active":false,"source":"ACE","proton_speed":400}]`)
	if _, err := ParseRTSWWind(b); !errors.Is(err, ErrNoValidData) {
		t.Errorf("no active spacecraft must be an error (feed down), got %v", err)
	}
}

func TestRTSWOutOfRangeBecomesGap(t *testing.T) {
	b := []byte(`[{"time_tag":"2026-11-25T17:47:00","active":true,"source":"SOLAR1","proton_speed":-99999,"proton_density":5,"proton_temperature":100000}]`)
	r, err := ParseRTSWWind(b)
	if err != nil {
		t.Fatal(err)
	}
	p := r.Data.(WindSeries).Points[0]
	if p.Speed != nil || p.Density == nil || r.Rejected != 1 {
		t.Errorf("bad speed should be nil (gap) with density kept: %+v rejected=%d", p, r.Rejected)
	}
}

func TestFlareClass(t *testing.T) {
	cases := map[float64]string{
		2.5942219394892163e-07: "B2.5", // matches NOAA's current_class in the fixture
		1e-6:                   "C1.0",
		9.99e-6:                "C9.9",
		1e-5:                   "M1.0",
		2.3e-4:                 "X2.3",
		1.23e-3:                "X12.3",
		5e-9:                   "A0.5",
	}
	for flux, want := range cases {
		if got := FlareClass(flux); got != want {
			t.Errorf("FlareClass(%g) = %s, want %s", flux, got, want)
		}
	}
}

func TestParseXraysLongChannelOnly(t *testing.T) {
	r, err := ParseXrays(fixture(t, "xrays.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(XraySeries)
	last := s.Points[len(s.Points)-1]
	if last.Class != "B2.5" || !last.Time.Equal(mustTime("2026-11-25T17:49:00Z")) {
		t.Errorf("last = %+v", last)
	}
	if s.Satellite != 18 {
		t.Errorf("satellite = %d", s.Satellite)
	}
}

func TestParseFlares(t *testing.T) {
	r, err := ParseFlares(fixture(t, "xray_flares_latest.json"))
	if err != nil {
		t.Fatal(err)
	}
	f := r.Data.(FlareStatus)
	if f.CurrentClass != "B2.4" || f.LatestEvent == nil || f.LatestEvent.MaxClass != "B3.1" || f.LatestEvent.End == nil {
		t.Errorf("flares = %+v / %+v", f, f.LatestEvent)
	}
}

// Regression: a real payload captured mid-rewrite on 2026-11-25 (missing the
// closing bracket). It must be rejected so the last good value is kept.
func TestFlaresTruncatedPayloadRejected(t *testing.T) {
	if _, err := ParseFlares(fixture(t, "xray_flares_truncated.json")); err == nil {
		t.Errorf("truncated JSON must not parse")
	}
}

func TestParseOvation(t *testing.T) {
	r, err := ParseOvation(fixture(t, "ovation.json"))
	if err != nil {
		t.Fatal(err)
	}
	o := r.Data.(Ovation)
	if !o.ObservationTime.Equal(mustTime("2026-11-25T17:43:00Z")) || !o.ForecastTime.Equal(mustTime("2026-11-25T18:51:00Z")) {
		t.Errorf("times = %v / %v", o.ObservationTime, o.ForecastTime)
	}
	// First three coordinates in the file: [0,-90,5], [0,-89,0], [0,-88,6].
	if o.At(0, -90) != 5 || o.At(0, -89) != 0 || o.At(0, -88) != 6 {
		t.Errorf("cell placement wrong: %d %d %d", o.At(0, -90), o.At(0, -89), o.At(0, -88))
	}
	// Negative longitudes wrap: -1 == 359.
	if o.At(-1, 65) != o.At(359, 65) {
		t.Errorf("longitude wrap broken")
	}
	var max uint8
	for _, v := range o.Grid {
		if v > max {
			max = v
		}
	}
	if max != 17 {
		t.Errorf("max probability = %d, fixture max is 17", max)
	}
}

func TestOvationRejectsWrongShape(t *testing.T) {
	b := []byte(`{"Observation Time":"2026-11-25T17:43:00Z","Forecast Time":"2026-11-25T18:51:00Z","coordinates":[[0,-90,5]]}`)
	if _, err := ParseOvation(b); err == nil || !strings.Contains(err.Error(), "expected 65160") {
		t.Errorf("truncated grid must fail loudly, got %v", err)
	}
}

func TestParseScales(t *testing.T) {
	r, err := ParseScales(fixture(t, "scales.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(Scales)
	now, ok := s.Day(0)
	if !ok || now.G == nil || *now.G != 0 || now.R == nil || *now.R != 0 {
		t.Fatalf("day 0 = %+v", now)
	}
	tomorrow, _ := s.Day(2)
	if tomorrow.G == nil || *tomorrow.G != 1 || tomorrow.GText != "minor" {
		t.Errorf("fixture forecasts G1 (minor) for 2026-11-26, got %+v", tomorrow)
	}
	if !r.DataTime.Equal(mustTime("2026-11-25T17:50:00")) {
		t.Errorf("DataTime = %v", r.DataTime)
	}
}

func TestParseAlerts(t *testing.T) {
	r, err := ParseAlerts(fixture(t, "alerts.json"))
	if err != nil {
		t.Fatal(err)
	}
	a := r.Data.(Alerts)
	if len(a.Items) != MaxAlerts {
		t.Errorf("items = %d, want capped at %d", len(a.Items), MaxAlerts)
	}
	first := a.Items[0]
	if first.ID != "A20F" || first.Kind != "WATCH" || !strings.HasPrefix(first.Title, "WATCH: Geomagnetic Storm Category G1") {
		t.Errorf("first = %q %q %q", first.ID, first.Kind, first.Title)
	}
	if strings.Contains(first.Message, "\r") {
		t.Errorf("CRLF not normalized")
	}
	if !r.DataTime.IsZero() {
		t.Errorf("alerts are not time-indexed; DataTime must be zero")
	}
	// An empty list (quiet Sun) is valid, not an error.
	if _, err := ParseAlerts([]byte(`[]`)); err != nil {
		t.Errorf("empty alerts should be valid: %v", err)
	}
}

func TestSunImageRequiresTimestamp(t *testing.T) {
	jpeg := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, make([]byte, 20_000)...)
	p := ParseSunImage("0193")
	h := http.Header{}
	if _, err := p(jpeg, h); err == nil {
		t.Errorf("image without Last-Modified must be rejected (can't show its age)")
	}
	h.Set("Last-Modified", "Wed, 25 Nov 2026 17:43:06 GMT")
	r, err := p(jpeg, h)
	if err != nil || !r.DataTime.Equal(time.Date(2026, 11, 25, 17, 43, 6, 0, time.UTC)) {
		t.Errorf("r=%v err=%v", r.DataTime, err)
	}
	if _, err := p([]byte("<html>404</html>"), h); err == nil {
		t.Errorf("HTML error page must not be accepted as an image")
	}
}
