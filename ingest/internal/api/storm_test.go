package api

import (
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

func stormServer(t *testing.T, now time.Time, withArchive bool) http.Handler {
	t.Helper()
	hub := feeds.NewHub(feeds.Registry())
	if withArchive {
		b, err := os.ReadFile(filepath.Join("..", "parse", "testdata", "gfz_kp_archive.txt"))
		if err != nil {
			t.Fatal(err)
		}
		res, err := parse.ParseKpArchive(b) // the sample is short; the feed would reject it as truncated
		if err != nil {
			t.Fatal(err)
		}
		hub.State("kp_archive").Set(res, now)
	}
	s := &Server{Hub: hub, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Now: func() time.Time { return now }, Version: "test"}
	return s.Handler()
}

func TestStormRankFromRealArchiveRows(t *testing.T) {
	now := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)
	h := stormServer(t, now, true)
	var out stormRankResp
	if rec := get(t, h, "/v1/storm/rank?kp=8.67", &out); rec.Code != 200 {
		t.Fatalf("code %d", rec.Code)
	}
	if out.LastReached == nil || out.LastReached.Date != "2024-10-10" || out.KpSource != "query" || *out.Kp != 26.0/3 {
		t.Fatalf("kp 9-: %+v", out)
	}
	if out.From == nil || *out.From != "1932-01-01" || out.Before != "2026-11-30" || out.Attribution == "" {
		t.Errorf("meta: %+v", out)
	}
	get(t, h, "/v1/storm/rank?kp=9", &out)
	if out.LastReached == nil || out.LastReached.Date != "2024-05-11" || out.LastReached.Ap == nil || *out.LastReached.Ap != 271 {
		t.Errorf("kp 9: %+v", out.LastReached)
	}
	// No fresh Kp estimate and no ?kp=: nothing is ranked, nothing invented.
	get(t, h, "/v1/storm/rank", &out)
	if out.Kp != nil || out.LastReached != nil {
		t.Errorf("ranked without a Kp: %+v", out)
	}
	for _, bad := range []string{"kp=10", "kp=-1", "kp=abc", "kp=NaN"} {
		if rec := get(t, h, "/v1/storm/rank?"+bad, nil); rec.Code != 400 {
			t.Errorf("%s: %d", bad, rec.Code)
		}
	}
}

func TestStormRankWithoutArchiveSaysSo(t *testing.T) {
	h := stormServer(t, time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC), false)
	var out stormRankResp
	get(t, h, "/v1/storm/rank?kp=7", &out)
	if out.Status != feeds.Down || out.LastReached != nil || out.From != nil {
		t.Errorf("no archive: %+v", out)
	}
}
