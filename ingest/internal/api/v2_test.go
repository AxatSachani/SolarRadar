package api

import (
	"math"
	"strings"
	"testing"

	"solarradar/ingest/internal/feeds"
)

func TestNowCarriesSecondWave(t *testing.T) {
	h := newTestServer(t)
	var now nowResponse
	get(t, h, "/v1/now", &now)
	d := now.Drivers
	// Newest joined minute in the fixtures: SOLAR1 17:47, v 381, By 1.92, Bz +2.88.
	if d.Time == nil || d.ClockAngle == nil || *d.ClockAngle != 33.7 || d.Coupling == nil || d.ArrivalMin == nil || *d.ArrivalMin != 65.6 {
		t.Errorf("drivers = %+v", d)
	}
	if d.Southward.Minutes != 0 {
		t.Errorf("Bz is northward in the fixture: %+v", d.Southward)
	}
	if now.HemiPower.North == nil || *now.HemiPower.North != 12 {
		t.Errorf("hemi = %+v", now.HemiPower)
	}
	if now.Dst.Latest == nil || now.Dst.Latest.Dst != -2 {
		t.Errorf("dst = %+v", now.Dst)
	}
	if now.Protons.SScale == nil || *now.Protons.SScale != 0 || now.Protons.P10 == nil {
		t.Errorf("protons = %+v", now.Protons)
	}
	if now.F107.Flux == nil || *now.F107.Flux != 88 {
		t.Errorf("f107 = %+v", now.F107)
	}
	if now.CMEs.Count7d != 27 || now.CMEs.EarthDirected == nil {
		t.Errorf("cmes = %d %v", now.CMEs.Count7d, now.CMEs.EarthDirected)
	}
}

func TestMissingFeedsDegradeToNullAndDown(t *testing.T) {
	h := newTestServer(t, "hemi_power", "wind", "protons")
	var now nowResponse
	get(t, h, "/v1/now", &now)
	if now.HemiPower.North != nil || now.HemiPower.Status != feeds.Down {
		t.Errorf("hemi = %+v", now.HemiPower)
	}
	// No plasma → no derived values that need speed; Bz run still from mag.
	if now.Drivers.Coupling != nil || now.Drivers.ArrivalMin != nil {
		t.Errorf("derived values without inputs: %+v", now.Drivers)
	}
	if now.Protons.SScale != nil {
		t.Errorf("S-scale without data")
	}
}

func TestOutlookEndpoint(t *testing.T) {
	h := newTestServer(t)
	var out outlookResp
	rec := get(t, h, "/v1/aurora/outlook?lat=70&lon=19", &out)
	if rec.Code != 200 || len(out.Nights) < 2 || out.KpNeeded != 0 || out.CloudsStatus != "unavailable" || out.Clouds != nil {
		t.Errorf("outlook = %d %+v", rec.Code, out)
	}
	if rec := get(t, h, "/v1/aurora/outlook?lat=100&lon=0", nil); rec.Code != 400 {
		t.Errorf("bad lat → %d", rec.Code)
	}
}

func TestPointHasLocalSky(t *testing.T) {
	h := newTestServer(t)
	var out struct {
		Local localSky `json:"local"`
	}
	get(t, h, "/v1/aurora/point?lat=52&lon=0", &out)
	if out.Local.GeomagneticLat < 52 || out.Local.GeomagneticLat > 55 || !out.Local.Reachable || out.Local.KpNeeded < 5.5 || out.Local.MoonPhase == "" {
		t.Errorf("local = %+v", out.Local)
	}
}

func TestSecondWaveSeries(t *testing.T) {
	h := newTestServer(t)
	for _, path := range []string{"/v1/space/hemipower", "/v1/space/dst", "/v1/space/protons", "/v1/space/outlook27",
		"/v1/space/discussion", "/v1/space/cmes", "/v1/space/stormprob", "/v1/sun/regions", "/v1/sun/flares", "/v1/space/enlil"} {
		var body map[string]any
		rec := get(t, h, path, &body)
		if rec.Code != 200 || body["status"] == nil {
			t.Errorf("%s: %d %v", path, rec.Code, body["status"])
		}
	}
	var en struct {
		Frames []struct{ URL string } `json:"frames"`
	}
	get(t, h, "/v1/space/enlil?step=3", &en)
	if len(en.Frames) != 57 || !strings.HasPrefix(en.Frames[0].URL, "/v1/space/enlil/enlil_com2_") {
		t.Errorf("frames = %d %+v", len(en.Frames), en.Frames[:1])
	}
}

func TestEnlilProxyIsAllowListed(t *testing.T) {
	h := newTestServer(t)
	for _, bad := range []string{"..%2f..%2fetc%2fpasswd", "enlil_com2_1_20990101T000000.jpg", "x.jpg"} {
		if rec := get(t, h, "/v1/space/enlil/"+bad, nil); rec.Code != 404 {
			t.Errorf("%s → %d", bad, rec.Code)
		}
	}
}

func TestSearchValidation(t *testing.T) {
	h := newTestServer(t)
	if rec := get(t, h, "/v1/places/search?q=%3Cscript%3E", nil); rec.Code != 400 {
		t.Errorf("bad query → %d", rec.Code)
	}
	if rec := get(t, h, "/v1/places/search?q=tromso", nil); rec.Code != 503 {
		t.Errorf("no weather client → %d", rec.Code)
	}
}

func TestSkyNearbyWithoutWeather(t *testing.T) {
	h := newTestServer(t)
	var out struct {
		Status string `json:"status"`
		Points []any  `json:"points"`
	}
	if rec := get(t, h, "/v1/sky/nearby?lat=56&lon=-3", &out); rec.Code != 200 || out.Status != "unavailable" || out.Points == nil {
		t.Errorf("nearby = %d %+v", rec.Code, out)
	}
	if rec := get(t, h, "/v1/sky/nearby?lat=x&lon=-3", nil); rec.Code != 400 {
		t.Errorf("bad lat → %d", rec.Code)
	}
}

func TestDistBearing(t *testing.T) {
	d, b := distBearing(56, -3, 57, -3)
	if math.Abs(d-111.2) > 0.5 || math.Abs(b) > 0.01 {
		t.Errorf("north: %v %v", d, b)
	}
	if _, b := distBearing(0, 0, 0, 1); math.Abs(b-90) > 0.01 {
		t.Errorf("east: %v", b)
	}
}

func TestAuroraMonth(t *testing.T) {
	h := newTestServer(t)
	var out struct {
		KpNeeded float64 `json:"kpNeeded"`
		Nights   []struct {
			Date  string  `json:"date"`
			MaxKp float64 `json:"maxKp"`
			Level string  `json:"level"`
		} `json:"nights"`
	}
	if rec := get(t, h, "/v1/aurora/month?lat=56&lon=-3", &out); rec.Code != 200 {
		t.Fatalf("code %d", rec.Code)
	}
	// Fixture outlook issued Nov 23 with 27 days; fixtureNow is Nov 25 → 25 days remain.
	if len(out.Nights) != 25 || out.Nights[0].Date != "2026-11-25" || out.Nights[2].MaxKp != 5 {
		t.Errorf("nights = %d first %+v", len(out.Nights), out.Nights[:3])
	}
}
