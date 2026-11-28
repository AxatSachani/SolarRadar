package sightings

import (
	"path/filepath"
	"testing"
	"time"
)

var night = time.Date(2026, 11, 26, 20, 0, 0, 0, time.UTC) // Tromsø: polar night

const tokA = "aaaaaaaaaaaaaaaaaaaaaaaa"
const tokB = "bbbbbbbbbbbbbbbbbbbbbbbb"

func TestAddValidation(t *testing.T) {
	s := New("", night)
	if _, _, err := s.Add(70, 19, "bright!", tokA, night); err != ErrIntensity {
		t.Errorf("intensity: %v", err)
	}
	if _, _, err := s.Add(95, 19, Faint, tokA, night); err != ErrLocation {
		t.Errorf("location: %v", err)
	}
	if _, _, err := s.Add(70, 19, Faint, "short", night); err != ErrClient {
		t.Errorf("client: %v", err)
	}
	noon := time.Date(2026, 11, 26, 12, 0, 0, 0, time.UTC)
	if _, _, err := s.Add(0, 0, Faint, tokA, noon); err != ErrDaylight {
		t.Errorf("daylight: %v", err)
	}
}

func TestDedupeCooldownAggregate(t *testing.T) {
	s := New("", night)
	if _, rep, err := s.Add(70, 19, Faint, tokA, night); err != nil || rep {
		t.Fatal(err, rep)
	}
	// Same browser, same cell, later: replaces (counts once), intensity updated.
	if _, rep, err := s.Add(70, 19, Strong, tokA, night.Add(10*time.Minute)); err != nil || !rep {
		t.Fatal("expected replace", err, rep)
	}
	// Same browser, another cell, too soon: refused.
	if _, _, err := s.Add(69, 20, Faint, tokA, night.Add(12*time.Minute)); err != ErrTooSoon {
		t.Errorf("cooldown: %v", err)
	}
	// Another browser in the same cell counts.
	if _, _, err := s.Add(70, 19, Camera, tokB, night.Add(15*time.Minute)); err != nil {
		t.Fatal(err)
	}
	cells := s.Cells(time.Hour, night.Add(20*time.Minute))
	if len(cells) != 1 || cells[0].Count != 2 || cells[0].Strongest != Strong || cells[0].ByIntensity[Camera] != 1 {
		t.Fatalf("cells = %+v", cells)
	}
	n := Near(cells, 69.6, 18.9, 300)
	if n.Count != 2 || n.Strongest != Strong || n.Latest == nil {
		t.Errorf("near = %+v", n)
	}
	if far := Near(cells, 40, -3, 300); far.Count != 0 {
		t.Errorf("far = %+v", far)
	}
	// Outside the window → not listed; after 24 h → pruned.
	if len(s.Cells(time.Minute, night.Add(3*time.Hour))) != 0 {
		t.Error("old reports listed")
	}
	s.mu.Lock()
	s.pruneLocked(night.Add(25 * time.Hour))
	left := len(s.reports)
	s.mu.Unlock()
	if left != 0 {
		t.Errorf("not pruned: %d", left)
	}
}

func TestCellCapAndPersistence(t *testing.T) {
	p := filepath.Join(t.TempDir(), "sightings.json")
	s := New(p, night)
	for i := 0; i < CellCapHour; i++ {
		tok := tokA + string(rune('A'+i%26)) + string(rune('a'+i/26))
		if _, _, err := s.Add(70, 19, Faint, tok, night.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(i, err)
		}
	}
	if _, _, err := s.Add(70, 19, Faint, tokB+"zz", night.Add(2*time.Minute)); err != ErrBusy {
		t.Errorf("cap: %v", err)
	}
	if err := s.Flush(night.Add(3 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	s2 := New(p, night.Add(4*time.Minute))
	if c := s2.Cells(time.Hour, night.Add(5*time.Minute)); len(c) != 1 || c[0].Count != CellCapHour {
		t.Fatalf("reloaded = %+v", c)
	}
	// Client hashes, never raw tokens, are stored.
	for _, r := range s2.reports {
		if len(r.Client) != 16 || r.Client == tokA {
			t.Fatalf("client stored as %q", r.Client)
		}
	}
}
