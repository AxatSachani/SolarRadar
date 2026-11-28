// Package sightings stores "I see aurora" reports from visitors (D-032).
//
// They are UNVERIFIED and kept apart from every measured or modeled value:
// nothing here feeds the verdict, alerts or forecasts. To keep them useful
// and hard to abuse, a report holds only a whole-degree cell (~100 km, like
// every location we store), an intensity from a fixed list, the time, and a
// hash of a random per-browser token (for de-duplication). No free text, no
// photos, no IP addresses. Reports from a sunlit sky are rejected; one
// browser counts once per cell (a newer report replaces its older one);
// reports expire after 24 h.
package sightings

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"os"
	"sort"
	"sync"
	"time"

	"solarradar/ingest/internal/aurora"
)

type Intensity string

const (
	Camera  Intensity = "camera"  // only on a camera / phone night mode
	Faint   Intensity = "faint"   // faint glow, visible to the eye
	Visible Intensity = "visible" // clearly visible, colour or structure
	Strong  Intensity = "strong"  // bright, moving, overhead
)

var rank = map[Intensity]int{Camera: 1, Faint: 2, Visible: 3, Strong: 4}

// Limits.
const (
	Keep         = 24 * time.Hour
	SameCell     = time.Hour        // a browser's newer report in the same cell replaces the older
	MoveCooldown = 20 * time.Minute // a browser can't report a different cell sooner than this
	CellCapHour  = 60               // reports per cell per hour beyond this are refused
	MaxSunElev   = -6.0             // degrees; brighter skies are rejected
)

var (
	ErrIntensity = errors.New("unknown intensity")
	ErrLocation  = errors.New("bad location")
	ErrClient    = errors.New("missing client token")
	ErrDaylight  = errors.New("the sky there is too bright for aurora right now")
	ErrTooSoon   = errors.New("you reported another place moments ago")
	ErrBusy      = errors.New("this area already has many reports this hour")
)

type Report struct {
	Time      time.Time `json:"time"`
	Lat       int       `json:"lat"`
	Lon       int       `json:"lon"`
	Intensity Intensity `json:"intensity"`
	Client    string    `json:"c"` // sha256(token)[:16]; never sent to clients
}

// Cell is the public, aggregated view of one ~100 km cell.
type Cell struct {
	Lat         int               `json:"lat"`
	Lon         int               `json:"lon"`
	Count       int               `json:"count"`
	Latest      time.Time         `json:"latest"`
	Strongest   Intensity         `json:"strongest"`
	ByIntensity map[Intensity]int `json:"byIntensity"`
}

type Store struct {
	mu      sync.Mutex
	path    string
	reports []Report
	dirty   bool
}

// New loads the store from path ("" = memory only) and drops expired reports.
func New(path string, now time.Time) *Store {
	s := &Store{path: path}
	if path != "" {
		if b, err := os.ReadFile(path); err == nil {
			_ = json.Unmarshal(b, &s.reports)
		}
	}
	s.mu.Lock()
	s.pruneLocked(now)
	s.mu.Unlock()
	return s
}

func HashClient(token string) string {
	h := sha256.Sum256([]byte("solarradar-sighting:" + token))
	return hex.EncodeToString(h[:8])
}

func (s *Store) pruneLocked(now time.Time) {
	keep := s.reports[:0]
	for _, r := range s.reports {
		if now.Sub(r.Time) < Keep && !r.Time.After(now.Add(time.Minute)) {
			keep = append(keep, r)
		}
	}
	if len(keep) != len(s.reports) {
		s.dirty = true
	}
	s.reports = keep
}

// Add validates and stores a report; replaced=true when it updated the same
// browser's earlier report in this cell.
func (s *Store) Add(lat, lon int, in Intensity, token string, now time.Time) (r Report, replaced bool, err error) {
	if _, ok := rank[in]; !ok {
		return r, false, ErrIntensity
	}
	if lat < -90 || lat > 90 || lon < -180 || lon > 180 {
		return r, false, ErrLocation
	}
	if len(token) < 16 || len(token) > 128 {
		return r, false, ErrClient
	}
	if aurora.SunElevation(now, float64(lat), float64(lon)) > MaxSunElev {
		return r, false, ErrDaylight
	}
	client := HashClient(token)
	r = Report{Time: now.UTC().Truncate(time.Second), Lat: lat, Lon: lon, Intensity: in, Client: client}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneLocked(now)
	inCell := 0
	for i := len(s.reports) - 1; i >= 0; i-- {
		x := s.reports[i]
		if x.Client == client {
			if x.Lat == lat && x.Lon == lon && now.Sub(x.Time) < SameCell {
				s.reports[i] = r
				s.dirty = true
				return r, true, nil
			}
			if (x.Lat != lat || x.Lon != lon) && now.Sub(x.Time) < MoveCooldown {
				return Report{}, false, ErrTooSoon
			}
		}
		if x.Lat == lat && x.Lon == lon && now.Sub(x.Time) < time.Hour {
			inCell++
		}
	}
	if inCell >= CellCapHour {
		return Report{}, false, ErrBusy
	}
	s.reports = append(s.reports, r)
	s.dirty = true
	return r, false, nil
}

// Cells aggregates reports newer than `within`, most recent first.
func (s *Store) Cells(within time.Duration, now time.Time) []Cell {
	s.mu.Lock()
	defer s.mu.Unlock()
	by := map[[2]int]*Cell{}
	for _, r := range s.reports {
		if now.Sub(r.Time) > within || r.Time.After(now.Add(time.Minute)) {
			continue
		}
		k := [2]int{r.Lat, r.Lon}
		c := by[k]
		if c == nil {
			c = &Cell{Lat: r.Lat, Lon: r.Lon, ByIntensity: map[Intensity]int{}}
			by[k] = c
		}
		c.Count++
		c.ByIntensity[r.Intensity]++
		if r.Time.After(c.Latest) {
			c.Latest = r.Time
		}
		if rank[r.Intensity] > rank[c.Strongest] {
			c.Strongest = r.Intensity
		}
	}
	out := make([]Cell, 0, len(by))
	for _, c := range by {
		out = append(out, *c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Latest.After(out[j].Latest) })
	return out
}

// Near summarises cells within km of a point.
type Summary struct {
	Count     int        `json:"count"`
	Cells     int        `json:"cells"`
	Latest    *time.Time `json:"latest"`
	Strongest Intensity  `json:"strongest,omitempty"`
}

func Near(cells []Cell, lat, lon, km float64) Summary {
	var s Summary
	for _, c := range cells {
		if distKm(lat, lon, float64(c.Lat), float64(c.Lon)) > km {
			continue
		}
		s.Count += c.Count
		s.Cells++
		if s.Latest == nil || c.Latest.After(*s.Latest) {
			t := c.Latest
			s.Latest = &t
		}
		if rank[c.Strongest] > rank[s.Strongest] {
			s.Strongest = c.Strongest
		}
	}
	return s
}

func distKm(a1, o1, a2, o2 float64) float64 {
	r := math.Pi / 180
	h := math.Pow(math.Sin((a2-a1)*r/2), 2) + math.Cos(a1*r)*math.Cos(a2*r)*math.Pow(math.Sin((o2-o1)*r/2), 2)
	return 2 * 6371 * math.Asin(math.Min(1, math.Sqrt(h)))
}

// Flush writes the store if it changed (atomic rename). Called periodically
// so a storm-night burst of reports costs one write, not thousands.
func (s *Store) Flush(now time.Time) error {
	s.mu.Lock()
	s.pruneLocked(now)
	if !s.dirty || s.path == "" {
		s.mu.Unlock()
		return nil
	}
	b, _ := json.Marshal(s.reports)
	s.dirty = false
	s.mu.Unlock()
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// Run flushes every interval until ctx ends (then once more).
func (s *Store) Run(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			_ = s.Flush(time.Now())
		case <-ctx.Done():
			_ = s.Flush(time.Now())
			return
		}
	}
}
