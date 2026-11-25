package verify

import (
	"path/filepath"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

func TestTrackPredictionsThenVerify(t *testing.T) {
	hub := feeds.NewHub(feeds.RegistryWith("x"))
	path := filepath.Join(t.TempDir(), "v.json")
	tr := New(hub, path)
	t0 := time.Date(2026, 11, 25, 0, 0, 0, 0, time.UTC)
	clock := t0
	tr.Now = func() time.Time { return clock }
	target := t0.Add(24 * time.Hour) // bin starting tomorrow 00 UTC

	setForecast := func(kp float64) {
		hub.State("kp_forecast").Set(parse.Result{Data: parse.KpSeries{Points: []parse.KpPoint{
			{Time: target, Kp: kp, Kind: parse.KpPredicted, BinMinutes: 180},
		}}, DataTime: clock}, clock)
	}
	// 24 h ahead NOAA says 5.33; 3 h ahead it says 4.0.
	setForecast(5.33)
	tr.Record()
	clock = target.Add(-3 * time.Hour)
	setForecast(4.0)
	tr.Record()
	// Observed: 4.67.
	clock = target.Add(4 * time.Hour)
	hub.State("kp_3h").Set(parse.Result{Data: parse.KpSeries{Points: []parse.KpPoint{
		{Time: target, Kp: 4.67, Kind: parse.KpObserved, BinMinutes: 180},
	}}, DataTime: target}, clock)
	tr.Record()

	rep := tr.Report(7)
	if len(rep.Bins) != 1 {
		t.Fatalf("bins = %d", len(rep.Bins))
	}
	b := rep.Bins[0]
	if *b.P24 != 5.33 || *b.P3 != 4.0 || *b.Observed != 4.67 {
		t.Fatalf("bin = %+v", b)
	}
	if rep.Lead24.N != 1 || *rep.Lead24.MAE != 0.66 || *rep.Lead24.Bias != 0.66 || rep.Lead24.FalseAlm != 1 {
		t.Errorf("lead24 = %+v", rep.Lead24)
	}
	if *rep.Lead3.MAE != 0.67 || *rep.Lead3.Bias != -0.67 || rep.Lead3.FalseAlm != 0 {
		t.Errorf("lead3 = %+v", rep.Lead3)
	}
	// Persistence.
	if r2 := New(hub, path); len(r2.bins) != 1 || r2.since.IsZero() {
		t.Errorf("not persisted")
	}
}

func TestNoStatsWithoutObservations(t *testing.T) {
	tr := New(feeds.NewHub(feeds.RegistryWith("x")), "")
	if rep := tr.Report(7); rep.Lead24.N != 0 || rep.Lead24.MAE != nil {
		t.Errorf("stats without data: %+v", rep.Lead24)
	}
}
