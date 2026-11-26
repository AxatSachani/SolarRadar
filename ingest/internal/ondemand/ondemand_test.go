package ondemand

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestParseCloudsRealFixture(t *testing.T) {
	b, _ := os.ReadFile("testdata/clouds_auto.json")
	fetched := time.Date(2026, 11, 25, 19, 0, 0, 0, time.UTC)
	c, err := ParseClouds(b, 70, 19, fetched)
	if err != nil {
		t.Fatal(err)
	}
	// First row is 17:00 Europe/Oslo (UTC+1) → 16:00 UTC; total 89, low 99.
	h := c.Hours[0]
	if c.Timezone != "Europe/Oslo" || !h.Time.Equal(time.Date(2026, 11, 25, 16, 0, 0, 0, time.UTC)) || h.Total != 89 || h.Low != 99 {
		t.Errorf("first hour = %+v tz %s", h, c.Timezone)
	}
	if len(c.Hours) != 81 {
		t.Errorf("hours = %d", len(c.Hours))
	}
	if _, err := ParseClouds([]byte(`{"hourly":{"time":["2026-11-25T17:00"],"cloud_cover":[1]}}`), 0, 0, fetched); err == nil {
		t.Errorf("mismatched arrays must fail")
	}
}

func TestParsePlaces(t *testing.T) {
	b, _ := os.ReadFile("testdata/geocode.json")
	ps, err := ParsePlaces(b)
	if err != nil || len(ps) == 0 || ps[0].Name != "Tromsø" || ps[0].Country != "Norway" || ps[0].Timezone != "Europe/Oslo" {
		t.Fatalf("places = %+v %v", ps, err)
	}
	if r, _ := ParsePlaces([]byte(`{}`)); len(r) != 0 {
		t.Errorf("no results must be empty list")
	}
}

func TestNormalizeQuery(t *testing.T) {
	for in, want := range map[string]string{" Tromsø ": "tromsø", "a": "", "St. John's": "st. john's", "<script>": "", "Reykjavík": "reykjavík"} {
		if got := NormalizeQuery(in); got != want {
			t.Errorf("%q → %q, want %q", in, got, want)
		}
	}
}

func TestCacheCoalescingAndBudget(t *testing.T) {
	var calls atomic.Int32
	body, _ := os.ReadFile("testdata/clouds_auto.json")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		time.Sleep(30 * time.Millisecond)
		w.Write(body)
	}))
	defer srv.Close()
	c := New("test")
	c.ForecastURL = srv.URL

	// 20 concurrent requests for the same cell → exactly one upstream call.
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := c.Clouds(context.Background(), 70, 19); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if n := calls.Load(); n != 1 {
		t.Fatalf("upstream calls = %d, want 1", n)
	}
	// Cached afterwards.
	c.Clouds(context.Background(), 70, 19)
	if calls.Load() != 1 {
		t.Errorf("cache miss")
	}
	// Burst limit: distinct cells beyond the bucket get ErrBusy, not a guess.
	busy := 0
	for lat := 0; lat < 30; lat++ {
		if _, err := c.Clouds(context.Background(), lat, 0); errors.Is(err, ErrBusy) {
			busy++
		}
	}
	if busy == 0 {
		t.Errorf("rate limit never engaged")
	}
	// Daily budget.
	c2 := New("test")
	c2.ForecastURL = srv.URL
	c2.budget = 1
	c2.Clouds(context.Background(), 1, 1)
	if _, err := c2.Clouds(context.Background(), 2, 2); !errors.Is(err, ErrBusy) {
		t.Errorf("budget not enforced: %v", err)
	}
}

func TestUpstreamErrorNotLeakingURL(t *testing.T) {
	c := New("test")
	c.ForecastURL = "http://127.0.0.1:1/secret-path"
	_, err := c.Clouds(context.Background(), 5, 5)
	if err == nil || err.Error() != "upstream unreachable" {
		t.Errorf("err = %v", err)
	}
}

func TestCloudsAroundOneRequestCostPerPoint(t *testing.T) {
	body, _ := os.ReadFile("testdata/clouds_auto.json")
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		n := len(strings.Split(r.URL.Query().Get("latitude"), ","))
		w.Write([]byte("["))
		for i := 0; i < n; i++ {
			if i > 0 {
				w.Write([]byte(","))
			}
			w.Write(body)
		}
		w.Write([]byte("]"))
	}))
	defer srv.Close()
	c := New("test")
	c.ForecastURL = srv.URL
	pts, err := c.CloudsAround(context.Background(), 60, 25)
	if err != nil || len(pts) != 13 || calls.Load() != 1 {
		t.Fatalf("pts=%d calls=%d err=%v", len(pts), calls.Load(), err)
	}
	// At 60°N the longitude step is 2° (≈ same distance as 1° of latitude).
	if pts[3].Lon != 27 || pts[11].Lon != 29 {
		t.Errorf("lon steps: %+v %+v", pts[3], pts[11])
	}
	if c.usedDay != 13 {
		t.Errorf("budget charged %d, want 13 (per location)", c.usedDay)
	}
	c.CloudsAround(context.Background(), 60, 25)
	if calls.Load() != 1 {
		t.Errorf("not cached")
	}
}

func TestParseCloudsUnixTime(t *testing.T) {
	b, _ := os.ReadFile("testdata/clouds_unix.json")
	c, err := ParseClouds(b, 70, 19, time.Now())
	if err != nil || len(c.Hours) < 70 || c.Timezone != "Europe/Oslo" {
		t.Fatalf("hours=%d tz=%s err=%v", len(c.Hours), c.Timezone, err)
	}
	for i := 1; i < len(c.Hours); i++ {
		if c.Hours[i].Time.Sub(c.Hours[i-1].Time) != time.Hour {
			t.Fatalf("hours not strictly hourly at %d", i)
		}
	}
	// Synthetic DST fall-back window: absolute times stay one hour apart.
	syn := []byte(`{"timezone":"Europe/Oslo","utc_offset_seconds":7200,"hourly":{"time":[1792976400,1792980000,1792983600],"cloud_cover":[1,2,3],"cloud_cover_low":[1,2,3],"cloud_cover_mid":[1,2,3],"cloud_cover_high":[1,2,3]}}`)
	d, _ := ParseClouds(syn, 60, 11, time.Now())
	if d.Hours[2].Time.Sub(d.Hours[0].Time) != 2*time.Hour {
		t.Errorf("DST window shifted")
	}
}

func TestCloudsAroundAllInvalidIsError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := len(strings.Split(r.URL.Query().Get("latitude"), ","))
		w.Write([]byte("["))
		for i := 0; i < n; i++ {
			if i > 0 {
				w.Write([]byte(","))
			}
			w.Write([]byte(`{"hourly":{"time":[],"cloud_cover":[]}}`))
		}
		w.Write([]byte("]"))
	}))
	defer srv.Close()
	c := New("test")
	c.ForecastURL = srv.URL
	if _, err := c.CloudsAround(context.Background(), 60, 25); err == nil {
		t.Errorf("all-invalid response must be an error, not an empty ok")
	}
}

func TestWeatherFieldsAndCommercialKey(t *testing.T) {
	b, _ := os.ReadFile("testdata/clouds_unix.json")
	c, err := ParseClouds(b, 70, 19, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	h := c.Hours[0]
	if h.TempC == nil || h.FeelsC == nil || h.WindKmh == nil || h.PrecipProb == nil || h.VisKm == nil {
		t.Fatalf("weather fields missing: %+v", h)
	}
	// Out-of-range values become null, not clamped.
	bad := []byte(`{"timezone":"GMT","hourly":{"time":[1795658400],"cloud_cover":[1],"cloud_cover_low":[1],"cloud_cover_mid":[1],"cloud_cover_high":[1],"temperature_2m":[999],"visibility":[null]}}`)
	d, _ := ParseClouds(bad, 0, 0, time.Now())
	if d.Hours[0].TempC != nil || d.Hours[0].VisKm != nil {
		t.Errorf("bad values not nulled: %+v", d.Hours[0])
	}
	// Commercial key: customer endpoint + apikey param; never in errors.
	var gotKey string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey = r.URL.Query().Get("apikey")
		w.Write(b)
	}))
	defer srv.Close()
	k := New("t").WithCommercialKey("SECRET123", 50000)
	if k.ForecastURL != "https://customer-api.open-meteo.com/v1/forecast" || k.budget != 50000 {
		t.Errorf("customer endpoint/budget not set")
	}
	k.ForecastURL = srv.URL
	if _, err := k.Clouds(context.Background(), 70, 19); err != nil || gotKey != "SECRET123" {
		t.Errorf("key not sent: %v %q", err, gotKey)
	}
	k2 := New("t").WithCommercialKey("SECRET123", 0)
	k2.ForecastURL = "http://127.0.0.1:1"
	if _, err := k2.Clouds(context.Background(), 1, 1); err == nil || strings.Contains(err.Error(), "SECRET") {
		t.Errorf("error leaks key: %v", err)
	}
}
