// Package history records every OVATION model run as it arrives, so the map
// can replay how the oval evolved (NOAA only publishes the latest run).
// Frames are stored compactly — only cells ≥ MinProb — and are exactly the
// runs we received: missed runs are gaps, never filled in (CLAUDE.md §2.1).
package history

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"os"
	"sync"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

// MinProb: cells below this are dropped from frames. 5% is the map's lowest
// band and the verdict's lowest threshold, so nothing the replay draws is lost.
const MinProb = 5

type Frame struct {
	Observation time.Time `json:"observationTime"`
	Forecast    time.Time `json:"forecastTime"`
	// Cells: repeated (uint16 LE grid index, uint8 probability) for cells ≥ MinProb.
	Cells []byte `json:"cells"`
}

// Encode packs a full OVATION grid.
func Encode(grid []uint8) []byte {
	out := make([]byte, 0, 4096)
	for i, p := range grid {
		if p >= MinProb {
			out = binary.LittleEndian.AppendUint16(out, uint16(i))
			out = append(out, p)
		}
	}
	return out
}

// Decode unpacks a frame into a full grid (for tests and server-side use).
func Decode(cells []byte, n int) []uint8 {
	g := make([]uint8, n)
	for i := 0; i+2 < len(cells); i += 3 {
		idx := int(binary.LittleEndian.Uint16(cells[i:]))
		if idx < n {
			g[idx] = cells[i+2]
		}
	}
	return g
}

type Recorder struct {
	Hub  *feeds.Hub
	Max  int    // frames kept (12 h at 5-minute runs = 144)
	Path string // persistence file ("" = memory only)

	mu     sync.RWMutex
	frames []Frame
}

func New(hub *feeds.Hub, path string) *Recorder {
	r := &Recorder{Hub: hub, Max: 144, Path: path}
	if path != "" {
		if b, err := os.ReadFile(path); err == nil {
			var fs []Frame
			if json.Unmarshal(b, &fs) == nil {
				r.frames = fs
			}
		}
	}
	return r
}

// Record appends the current OVATION run if it is newer than the last frame.
func (r *Recorder) Record() bool {
	st := r.Hub.State("ovation")
	if st == nil {
		return false
	}
	res := st.Get()
	if res == nil {
		return false
	}
	o := res.Data.(parse.Ovation)
	r.mu.Lock()
	defer r.mu.Unlock()
	if n := len(r.frames); n > 0 && !o.ObservationTime.After(r.frames[n-1].Observation) {
		return false
	}
	r.frames = append(r.frames, Frame{Observation: o.ObservationTime, Forecast: o.ForecastTime, Cells: Encode(o.Grid)})
	if len(r.frames) > r.Max {
		r.frames = append([]Frame(nil), r.frames[len(r.frames)-r.Max:]...)
	}
	if r.Path != "" {
		if b, err := json.Marshal(r.frames); err == nil {
			tmp := r.Path + ".tmp"
			if os.WriteFile(tmp, b, 0o640) == nil {
				_ = os.Rename(tmp, r.Path)
			}
		}
	}
	return true
}

// Run records new runs until ctx ends.
func (r *Recorder) Run(ctx context.Context) {
	r.Record()
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			r.Record()
		}
	}
}

// Frames returns frames observed after since, at least step apart (newest kept).
func (r *Recorder) Frames(since time.Time, step time.Duration) []Frame {
	r.mu.RLock()
	defer r.mu.RUnlock()
	var out []Frame
	for i := len(r.frames) - 1; i >= 0; i-- {
		f := r.frames[i]
		if !f.Observation.After(since) {
			break
		}
		if len(out) > 0 && out[len(out)-1].Observation.Sub(f.Observation) < step {
			continue
		}
		out = append(out, f)
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out
}
