// Package verify tracks how good NOAA's Kp forecast is. NOAA's product
// replaces past forecast bins with observations, so the original predictions
// are lost; we record, for every 3-hour bin, what NOAA predicted ~24 h and
// ~3 h ahead, and later compare with the observed Kp (DECISIONS D-020).
// Only values NOAA actually published are stored; nothing is back-filled.
package verify

import (
	"context"
	"encoding/json"
	"math"
	"os"
	"sort"
	"sync"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

// Lead windows (hours from when we saw the forecast to the bin start).
const (
	Lead24Min, Lead24Max = 21.0, 27.0
	Lead3Min, Lead3Max   = 0.0, 6.0
	keepDays             = 60
)

type Bin struct {
	Start    time.Time  `json:"start"`
	P24      *float64   `json:"predicted24"` // NOAA prediction seen 21–27 h ahead
	P24Seen  *time.Time `json:"predicted24Seen,omitempty"`
	P3       *float64   `json:"predicted3"` // NOAA prediction seen 0–6 h ahead
	P3Seen   *time.Time `json:"predicted3Seen,omitempty"`
	Observed *float64   `json:"observed"`
}

type Tracker struct {
	Hub  *feeds.Hub
	Path string
	Now  func() time.Time

	mu    sync.RWMutex
	bins  map[int64]*Bin
	since time.Time // when tracking started (first record)
}

type persisted struct {
	Since time.Time `json:"since"`
	Bins  []*Bin    `json:"bins"`
}

func New(hub *feeds.Hub, path string) *Tracker {
	t := &Tracker{Hub: hub, Path: path, Now: func() time.Time { return time.Now().UTC() }, bins: map[int64]*Bin{}}
	if b, err := os.ReadFile(path); err == nil {
		var p persisted
		if json.Unmarshal(b, &p) == nil {
			t.since = p.Since
			for _, x := range p.Bins {
				t.bins[x.Start.Unix()] = x
			}
		}
	}
	return t
}

// Record captures predictions in the lead windows and observations.
func (t *Tracker) Record() {
	now := t.Now()
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.since.IsZero() {
		t.since = now
	}
	bin := func(start time.Time) *Bin {
		k := start.Unix()
		if t.bins[k] == nil {
			t.bins[k] = &Bin{Start: start}
		}
		return t.bins[k]
	}
	if r := t.Hub.State("kp_forecast").Get(); r != nil && t.Hub.State("kp_forecast").Health(now).Status != feeds.Down {
		for _, p := range r.Data.(parse.KpSeries).Points {
			if p.Kind != parse.KpPredicted {
				continue
			}
			lead := p.Time.Sub(now).Hours()
			kp, seen := p.Kp, now
			switch {
			case lead >= Lead24Min && lead <= Lead24Max:
				b := bin(p.Time)
				// Keep the prediction closest to exactly 24 h ahead.
				if b.P24 == nil || math.Abs(lead-24) < math.Abs(b.Start.Sub(*b.P24Seen).Hours()-24) {
					b.P24, b.P24Seen = &kp, &seen
				}
			case lead >= Lead3Min && lead <= Lead3Max:
				b := bin(p.Time)
				if b.P3 == nil || math.Abs(lead-3) < math.Abs(b.Start.Sub(*b.P3Seen).Hours()-3) {
					b.P3, b.P3Seen = &kp, &seen
				}
			}
		}
	}
	if r := t.Hub.State("kp_3h").Get(); r != nil {
		for _, p := range r.Data.(parse.KpSeries).Points {
			if b, ok := t.bins[p.Time.Unix()]; ok && p.Kind == parse.KpObserved {
				kp := p.Kp
				b.Observed = &kp
			}
		}
	}
	cut := now.AddDate(0, 0, -keepDays).Unix()
	for k := range t.bins {
		if k < cut {
			delete(t.bins, k)
		}
	}
	t.saveLocked()
}

func (t *Tracker) saveLocked() {
	if t.Path == "" {
		return
	}
	p := persisted{Since: t.since}
	for _, b := range t.bins {
		p.Bins = append(p.Bins, b)
	}
	b, err := json.Marshal(p)
	if err != nil {
		return
	}
	tmp := t.Path + ".tmp"
	if os.WriteFile(tmp, b, 0o640) == nil {
		_ = os.Rename(tmp, t.Path)
	}
}

func (t *Tracker) Run(ctx context.Context) {
	t.Record()
	tk := time.NewTicker(10 * time.Minute)
	defer tk.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tk.C:
			t.Record()
		}
	}
}

// Stats summarizes forecast skill for one lead time over verified bins.
type Stats struct {
	N        int      `json:"n"`
	MAE      *float64 `json:"mae"`  // mean absolute error, Kp units
	Bias     *float64 `json:"bias"` // mean(predicted − observed); + = over-forecast
	Within1  *float64 `json:"within1"`
	Storms   int      `json:"storms"`      // observed bins with Kp ≥ 5
	Hits     int      `json:"hits"`        // storms predicted (≥ 5)
	FalseAlm int      `json:"falseAlarms"` // predicted ≥ 5, observed < 5
}

func stats(bins []*Bin, pred func(*Bin) *float64) Stats {
	var s Stats
	var sumAbs, sum float64
	within := 0
	for _, b := range bins {
		p := pred(b)
		if p == nil || b.Observed == nil {
			continue
		}
		d := *p - *b.Observed
		s.N++
		sumAbs += math.Abs(d)
		sum += d
		if math.Abs(d) <= 1 {
			within++
		}
		if *b.Observed >= 5 {
			s.Storms++
			if *p >= 5 {
				s.Hits++
			}
		} else if *p >= 5 {
			s.FalseAlm++
		}
	}
	if s.N > 0 {
		r := func(v float64) *float64 { x := math.Round(v*100) / 100; return &x }
		s.MAE, s.Bias, s.Within1 = r(sumAbs/float64(s.N)), r(sum/float64(s.N)), r(float64(within)/float64(s.N))
	}
	return s
}

type Report struct {
	Since  time.Time `json:"since"`
	Bins   []*Bin    `json:"bins"` // oldest first, within the window
	Lead24 Stats     `json:"lead24"`
	Lead3  Stats     `json:"lead3"`
}

// Report returns bins in [now−days, now+1d] and skill over verified ones.
func (t *Tracker) Report(days int) Report {
	now := t.Now()
	t.mu.RLock()
	defer t.mu.RUnlock()
	from := now.AddDate(0, 0, -days)
	var bins []*Bin
	for _, b := range t.bins {
		if b.Start.After(from) && b.Start.Before(now.Add(30*time.Hour)) {
			cp := *b
			bins = append(bins, &cp)
		}
	}
	sort.Slice(bins, func(i, j int) bool { return bins[i].Start.Before(bins[j].Start) })
	return Report{
		Since:  t.since,
		Bins:   bins,
		Lead24: stats(bins, func(b *Bin) *float64 { return b.P24 }),
		Lead3:  stats(bins, func(b *Bin) *float64 { return b.P3 }),
	}
}
