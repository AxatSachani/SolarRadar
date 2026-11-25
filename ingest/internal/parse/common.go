// Package parse turns raw upstream payloads into SolarRadar's normalized model.
//
// Rules (CLAUDE.md §2, §6):
//   - Parsers are pure: bytes in, normalized value + data timestamp out.
//   - Every value is range-checked. Out-of-range or null values are DROPPED
//     (leaving a visible gap), never replaced with a guess.
//   - If nothing valid remains, the parser returns an error and the feed is
//     marked unhealthy upstream of here.
//
// Every parser is tested against real payloads saved in testdata/.
package parse

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

// Result is what every parser returns.
type Result struct {
	// Data is the normalized value served by the API.
	Data any
	// DataTime is the timestamp of the newest observation in Data (the data's
	// own clock, not when we fetched it). Zero means "not time-indexed" (e.g.
	// the alerts list), in which case freshness is judged by fetch success.
	DataTime time.Time
	// Rejected counts rows dropped by validation (exposed in /v1/health).
	Rejected int
}

// ErrNoValidData is returned when a payload parses but nothing passes validation.
var ErrNoValidData = errors.New("payload contained no valid data")

// NOAA timestamps come in several spellings, all UTC. Some have a "Z", some
// don't, one uses a space separator and milliseconds.
var timeLayouts = []string{
	time.RFC3339,
	"2006-01-02T15:04:05",
	"2006-01-02T15:04:05.000",
	"2006-01-02 15:04:05.000",
	"2006-01-02 15:04:05",
}

// ParseTime parses any NOAA timestamp spelling and returns it in UTC.
func ParseTime(s string) (time.Time, error) {
	s = strings.TrimSpace(s)
	for _, l := range timeLayouts {
		if t, err := time.ParseInLocation(l, s, time.UTC); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("unrecognized timestamp %q", s)
}

// inRange reports whether v is a finite number within [lo, hi].
func inRange(v, lo, hi float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= lo && v <= hi
}

// Physical plausibility bounds. Deliberately generous: their job is to catch
// sentinel values (-9999, 1e30) and unit errors, not to censor real extremes.
// The fastest CMEs on record exceed 2500 km/s at L1, so speed allows 3500.
const (
	KpMin, KpMax           = 0.0, 9.0
	SpeedMin, SpeedMax     = 100.0, 3500.0 // km/s
	DensityMin, DensityMax = 0.0, 300.0    // protons/cm³
	TempMin, TempMax       = 1e3, 1e8      // K
	BtMin, BtMax           = 0.0, 300.0    // nT
	BzMin, BzMax           = -300.0, 300.0 // nT (also used for Bx, By)
	FluxMin, FluxMax       = 1e-10, 1e-1   // W/m², GOES 0.1–0.8 nm
)
