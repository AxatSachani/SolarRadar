package store_test

import (
	"errors"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	. "solarradar/ingest/internal/store"
)

// Every registered feed id must be persistable. Regression: sun_HMIIC was
// rejected by a lower-case-only pattern, so the HMI image was lost on restart.
func TestEveryRegisteredFeedPersists(t *testing.T) {
	s, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range feeds.Registry() {
		want := Meta{FetchedAt: time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC), ETag: `"x"`}
		if err := s.Save(f.ID, []byte("payload"), want); err != nil {
			t.Fatalf("save %s: %v", f.ID, err)
		}
		body, got, err := s.Load(f.ID)
		if err != nil || string(body) != "payload" || !got.FetchedAt.Equal(want.FetchedAt) || got.ETag != want.ETag {
			t.Fatalf("load %s: %q %+v %v", f.ID, body, got, err)
		}
	}
}

func TestRejectsUnsafeIDs(t *testing.T) {
	s, _ := New(t.TempDir())
	for _, id := range []string{"", "../etc", "a/b", "a.b", "kp 3h"} {
		if err := s.Save(id, nil, Meta{}); err == nil {
			t.Errorf("id %q accepted", id)
		}
	}
	if _, _, err := s.Load("never_saved"); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing feed: got %v", err)
	}
}
