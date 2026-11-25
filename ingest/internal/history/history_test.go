package history

import (
	"path/filepath"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

const n = parse.OvationLons * parse.OvationLats

func setRun(hub *feeds.Hub, t time.Time, cell int, p uint8) {
	g := make([]uint8, n)
	g[cell] = p
	g[n-1] = 4 // below MinProb: must be dropped
	hub.State("ovation").Set(parse.Result{Data: parse.Ovation{Grid: g, ObservationTime: t, ForecastTime: t.Add(70 * time.Minute)}, DataTime: t}, t)
}

func TestEncodeDecode(t *testing.T) {
	g := make([]uint8, n)
	g[0], g[12345], g[n-2] = 5, 60, 99
	g[7] = 4
	c := Encode(g)
	if len(c) != 9 {
		t.Fatalf("encoded %d bytes", len(c))
	}
	back := Decode(c, n)
	if back[0] != 5 || back[12345] != 60 || back[n-2] != 99 || back[7] != 0 {
		t.Errorf("round trip lost data")
	}
}

func TestRecordDedupTrimAndPersist(t *testing.T) {
	hub := feeds.NewHub(feeds.RegistryWith("x"))
	path := filepath.Join(t.TempDir(), "h.json")
	r := New(hub, path)
	r.Max = 3
	t0 := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		setRun(hub, t0.Add(time.Duration(i)*5*time.Minute), 1000+i, 50)
		if !r.Record() {
			t.Fatalf("run %d not recorded", i)
		}
		if r.Record() {
			t.Fatalf("same run recorded twice")
		}
	}
	fs := r.Frames(time.Time{}, 0)
	if len(fs) != 3 || !fs[0].Observation.Equal(t0.Add(10*time.Minute)) {
		t.Fatalf("frames = %d first %v", len(fs), fs[0].Observation)
	}
	// Step thinning keeps the newest and goes back ≥ step apart.
	if got := r.Frames(time.Time{}, 10*time.Minute); len(got) != 2 || !got[1].Observation.Equal(t0.Add(20*time.Minute)) {
		t.Errorf("thinned = %d", len(got))
	}
	// Reload from disk.
	r2 := New(hub, path)
	if len(r2.Frames(time.Time{}, 0)) != 3 {
		t.Errorf("not persisted")
	}
}
