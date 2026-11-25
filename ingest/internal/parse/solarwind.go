package parse

import (
	"encoding/json"
	"fmt"
	"sort"
	"time"
)

// Spacecraft display names for NOAA RTSW source codes.
var spacecraftNames = map[string]string{
	"SOLAR1": "SWFO-L1",
	"ACE":    "ACE",
	"IMAP":   "IMAP",
	"DSCOVR": "DSCOVR",
}

// SpacecraftName maps an RTSW source code to a human name (code if unknown).
func SpacecraftName(code string) string {
	if n, ok := spacecraftNames[code]; ok {
		return n
	}
	return code
}

// WindPoint is one minute of plasma data from the ACTIVE L1 spacecraft.
// Nil fields were null or out of range upstream; they are gaps, not zeros.
type WindPoint struct {
	Time        time.Time `json:"time"`
	Speed       *float64  `json:"speed"`       // km/s
	Density     *float64  `json:"density"`     // protons/cm³
	Temperature *float64  `json:"temperature"` // K
	Source      string    `json:"source"`
}

// MagPoint is one minute of IMF data from the ACTIVE L1 spacecraft.
type MagPoint struct {
	Time   time.Time `json:"time"`
	Bt     *float64  `json:"bt"`    // nT, total field
	BxGSM  *float64  `json:"bxGsm"` // nT
	ByGSM  *float64  `json:"byGsm"` // nT, dawn-dusk component (sets the clock angle)
	BzGSM  *float64  `json:"bzGsm"` // nT, southward (negative) drives aurora
	Source string    `json:"source"`
}

type WindSeries struct {
	Points []WindPoint `json:"points"`
}

type MagSeries struct {
	Points []MagPoint `json:"points"`
}

func bounded(v *float64, lo, hi float64, rejected *int) *float64 {
	if v == nil {
		return nil
	}
	if !inRange(*v, lo, hi) {
		*rejected++
		return nil
	}
	x := *v
	return &x
}

// ParseRTSWWind parses json/rtsw/rtsw_wind_1m.json.
// Only rows with active == true are used (DECISIONS D-003).
func ParseRTSWWind(b []byte) (Result, error) {
	var rows []struct {
		TimeTag     string   `json:"time_tag"`
		Active      bool     `json:"active"`
		Source      string   `json:"source"`
		Speed       *float64 `json:"proton_speed"`
		Density     *float64 `json:"proton_density"`
		Temperature *float64 `json:"proton_temperature"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("rtsw_wind: %w", err)
	}
	rej := 0
	var pts []WindPoint
	for _, r := range rows {
		if !r.Active {
			continue // another spacecraft's data — not an error, just not ours
		}
		t, err := ParseTime(r.TimeTag)
		if err != nil {
			rej++
			continue
		}
		p := WindPoint{
			Time:        t,
			Speed:       bounded(r.Speed, SpeedMin, SpeedMax, &rej),
			Density:     bounded(r.Density, DensityMin, DensityMax, &rej),
			Temperature: bounded(r.Temperature, TempMin, TempMax, &rej),
			Source:      SpacecraftName(r.Source),
		}
		if p.Speed == nil && p.Density == nil && p.Temperature == nil {
			continue
		}
		pts = append(pts, p)
	}
	if len(pts) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].Time.Before(pts[j].Time) })
	return Result{Data: WindSeries{Points: pts}, DataTime: pts[len(pts)-1].Time, Rejected: rej}, nil
}

// ParseRTSWMag parses json/rtsw/rtsw_mag_1m.json (active spacecraft only).
func ParseRTSWMag(b []byte) (Result, error) {
	var rows []struct {
		TimeTag string   `json:"time_tag"`
		Active  bool     `json:"active"`
		Source  string   `json:"source"`
		Bt      *float64 `json:"bt"`
		BxGSM   *float64 `json:"bx_gsm"`
		ByGSM   *float64 `json:"by_gsm"`
		BzGSM   *float64 `json:"bz_gsm"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("rtsw_mag: %w", err)
	}
	rej := 0
	var pts []MagPoint
	for _, r := range rows {
		if !r.Active {
			continue
		}
		t, err := ParseTime(r.TimeTag)
		if err != nil {
			rej++
			continue
		}
		p := MagPoint{
			Time:   t,
			Bt:     bounded(r.Bt, BtMin, BtMax, &rej),
			BxGSM:  bounded(r.BxGSM, BzMin, BzMax, &rej),
			ByGSM:  bounded(r.ByGSM, BzMin, BzMax, &rej),
			BzGSM:  bounded(r.BzGSM, BzMin, BzMax, &rej),
			Source: SpacecraftName(r.Source),
		}
		if p.Bt == nil && p.BzGSM == nil {
			continue
		}
		pts = append(pts, p)
	}
	if len(pts) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].Time.Before(pts[j].Time) })
	return Result{Data: MagSeries{Points: pts}, DataTime: pts[len(pts)-1].Time, Rejected: rej}, nil
}
