package parse

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"time"
)

// LongChannel is the GOES band used for the standard A/B/C/M/X flare scale.
const LongChannel = "0.1-0.8nm"

// XrayPoint is one minute of GOES long-channel X-ray flux.
type XrayPoint struct {
	Time  time.Time `json:"time"`
	Flux  float64   `json:"flux"`  // W/m²
	Class string    `json:"class"` // e.g. "B2.5", derived from Flux
}

type XraySeries struct {
	Satellite int         `json:"satellite"`
	Points    []XrayPoint `json:"points"`
}

// FlareClass converts a 0.1–0.8 nm flux (W/m²) to the GOES letter class.
// A < 1e-7 ≤ B < 1e-6 ≤ C < 1e-5 ≤ M < 1e-4 ≤ X. X is open-ended (X12.3 is valid).
func FlareClass(flux float64) string {
	type band struct {
		letter string
		base   float64
	}
	bands := []band{{"X", 1e-4}, {"M", 1e-5}, {"C", 1e-6}, {"B", 1e-7}, {"A", 1e-8}}
	base, letter := 1e-8, "A"
	for _, b := range bands {
		if flux >= b.base {
			base, letter = b.base, b.letter
			break
		}
	}
	// Truncate to one decimal, as NOAA does. The epsilon absorbs float error:
	// 1.23e-3/1e-4*10 evaluates to 122.99999… and would otherwise floor to X12.2.
	v := math.Floor(flux/base*10+1e-6) / 10
	return fmt.Sprintf("%s%.1f", letter, v)
}

// ParseXrays parses json/goes/primary/xrays-1-day.json, long channel only.
func ParseXrays(b []byte) (Result, error) {
	var rows []struct {
		TimeTag   string   `json:"time_tag"`
		Satellite int      `json:"satellite"`
		Flux      *float64 `json:"flux"`
		Energy    string   `json:"energy"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("xrays: %w", err)
	}
	rej := 0
	sat := 0
	var pts []XrayPoint
	for _, r := range rows {
		if r.Energy != LongChannel {
			continue
		}
		t, err := ParseTime(r.TimeTag)
		if err != nil || r.Flux == nil || !inRange(*r.Flux, FluxMin, FluxMax) {
			rej++
			continue
		}
		sat = r.Satellite
		pts = append(pts, XrayPoint{Time: t, Flux: *r.Flux, Class: FlareClass(*r.Flux)})
	}
	if len(pts) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].Time.Before(pts[j].Time) })
	return Result{Data: XraySeries{Satellite: sat, Points: pts}, DataTime: pts[len(pts)-1].Time, Rejected: rej}, nil
}

var flareClassRe = regexp.MustCompile(`^[ABCMX]\d+(\.\d+)?$`)

// FlareStatus is NOAA's current X-ray class plus the most recent flare event.
type FlareStatus struct {
	Time         time.Time  `json:"time"`
	Satellite    int        `json:"satellite"`
	CurrentClass string     `json:"currentClass"`
	LatestEvent  *FlareInfo `json:"latestEvent,omitempty"`
}

type FlareInfo struct {
	Begin    time.Time  `json:"begin"`
	Peak     *time.Time `json:"peak,omitempty"`
	End      *time.Time `json:"end,omitempty"` // nil = still in progress
	MaxClass string     `json:"maxClass"`
}

// ParseFlares parses json/goes/primary/xray-flares-latest.json.
func ParseFlares(b []byte) (Result, error) {
	var rows []struct {
		TimeTag      string  `json:"time_tag"`
		Satellite    int     `json:"satellite"`
		CurrentClass string  `json:"current_class"`
		BeginTime    *string `json:"begin_time"`
		MaxTime      *string `json:"max_time"`
		EndTime      *string `json:"end_time"`
		MaxClass     *string `json:"max_class"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("flares: %w", err)
	}
	if len(rows) == 0 {
		return Result{}, ErrNoValidData
	}
	r := rows[0]
	t, err := ParseTime(r.TimeTag)
	if err != nil || !flareClassRe.MatchString(r.CurrentClass) {
		return Result{}, ErrNoValidData
	}
	fs := FlareStatus{Time: t, Satellite: r.Satellite, CurrentClass: r.CurrentClass}
	if r.BeginTime != nil && r.MaxClass != nil && flareClassRe.MatchString(*r.MaxClass) {
		if bt, err := ParseTime(*r.BeginTime); err == nil {
			fi := &FlareInfo{Begin: bt, MaxClass: *r.MaxClass}
			if r.MaxTime != nil {
				if mt, err := ParseTime(*r.MaxTime); err == nil {
					fi.Peak = &mt
				}
			}
			if r.EndTime != nil {
				if et, err := ParseTime(*r.EndTime); err == nil {
					fi.End = &et
				}
			}
			fs.LatestEvent = fi
		}
	}
	return Result{Data: fs, DataTime: t}, nil
}
