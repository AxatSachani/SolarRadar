package api

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/sightings"
)

func TestSightingEndpoints(t *testing.T) {
	night := time.Date(2026, 11, 26, 20, 0, 0, 0, time.UTC)
	s := &Server{
		Hub: feeds.NewHub(feeds.RegistryWith("x")), Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
		Now: func() time.Time { return night }, Sightings: sightings.New("", night),
	}
	h := s.Handler()
	tok := "tok-0123456789abcdef"
	// Fractional coordinates are rounded to whole degrees.
	rec := post(h, "/v1/sightings", "application/json", `{"lat":69.65,"lon":18.96,"intensity":"visible","client":"`+tok+`"}`)
	if rec.Code != 201 {
		t.Fatalf("add: %d %s", rec.Code, rec.Body)
	}
	var add struct {
		Report struct{ Lat, Lon int } `json:"report"`
		Near   struct{ Count int }    `json:"near"`
	}
	json.Unmarshal(rec.Body.Bytes(), &add)
	if add.Report.Lat != 70 || add.Report.Lon != 19 || add.Near.Count != 1 {
		t.Errorf("add = %s", rec.Body)
	}
	// Bad intensity, form posts, missing coordinates.
	if c := post(h, "/v1/sightings", "application/json", `{"lat":70,"lon":19,"intensity":"huge","client":"`+tok+`"}`).Code; c != 400 {
		t.Errorf("bad intensity: %d", c)
	}
	if c := post(h, "/v1/sightings", "application/x-www-form-urlencoded", `lat=70`).Code; c != 415 {
		t.Errorf("form post: %d", c)
	}
	// Per-IP rate limit (burst 3): the fourth write from this address is refused.
	if c := post(h, "/v1/sightings", "application/json", `{"intensity":"faint","client":"`+tok+`"}`).Code; c != 429 {
		t.Errorf("rate limit: %d", c)
	}
	// From another address: missing coordinates are a 400, never 0°,0°.
	mr := httptest.NewRecorder()
	mq := httptest.NewRequest(http.MethodPost, "/v1/sightings", strings.NewReader(`{"intensity":"faint","client":"`+tok+`"}`))
	mq.Header.Set("Content-Type", "application/json")
	mq.RemoteAddr = "198.51.100.7:4000"
	h.ServeHTTP(mr, mq)
	if mr.Code != 400 {
		t.Errorf("missing coords: %d", mr.Code)
	}
	// Listing: aggregated, no client tokens or hashes leak.
	req := httptest.NewRequest(http.MethodGet, "/v1/sightings?hours=3", nil)
	lr := httptest.NewRecorder()
	h.ServeHTTP(lr, req)
	body := lr.Body.String()
	if lr.Code != 200 || !strings.Contains(body, `"total":1`) || strings.Contains(body, tok) || strings.Contains(body, sightings.HashClient(tok)) || strings.Contains(body, `"c"`) {
		t.Fatalf("list: %d %s", lr.Code, body)
	}
}
