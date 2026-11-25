package aurora

import (
	"fmt"
	"math"
	"time"

	"solarradar/ingest/internal/parse"
)

// Level is the aurora outlook, ordered from best to worst.
type Level string

const (
	Likely   Level = "likely"
	Possible Level = "possible"
	Low      Level = "low"
	Unlikely Level = "unlikely"
	NotNow   Level = "not_now" // aurora activity may exist but the sky is too bright
)

// Sky describes how dark it is at the location right now.
type Sky string

const (
	Dark     Sky = "dark"     // Sun below -12° (nautical twilight over)
	Twilight Sky = "twilight" // -12° .. -6°: only bright aurora shows
	Bright   Sky = "bright"   // above -6°: daylight / civil twilight
)

// Thresholds (OVATION probability of aurora overhead, 0–100). Initial values,
// documented in SPEC.md and DECISIONS D-005; recalibrate with evidence, not vibes.
const (
	OverheadLikely   = 50
	OverheadPossible = 20
	HorizonPossible  = 30
	OverheadLow      = 5
	HorizonLow       = 10
	// HorizonReachDeg: aurora at ~100–300 km altitude can be seen low on the
	// horizon from roughly 500–1000 km equatorward. 5° latitude ≈ 555 km —
	// deliberately conservative.
	HorizonReachDeg = 5
	HorizonLonDeg   = 2
)

// Verdict is the answer to "can I see the aurora from here, now?".
type Verdict struct {
	Lat          int       `json:"lat"`
	Lon          int       `json:"lon"`
	Hemisphere   string    `json:"hemisphere"`
	Overhead     int       `json:"overheadProbability"`
	Horizon      int       `json:"horizonProbability"` // max within HorizonReachDeg poleward
	Activity     Level     `json:"activity"`           // ignoring daylight
	Where        string    `json:"where"`              // overhead | horizon | none
	Sky          Sky       `json:"sky"`
	SunElevation float64   `json:"sunElevation"`
	Level        Level     `json:"level"` // final, after the sky check
	Headline     string    `json:"headline"`
	Reason       string    `json:"reason"`
	Basis        string    `json:"basis"` // always "modeled"
	Model        string    `json:"model"`
	ObservedAt   time.Time `json:"observationTime"`
	ForecastFor  time.Time `json:"forecastTime"`
	ComputedAt   time.Time `json:"computedAt"`
}

// SkyAt classifies darkness from solar elevation.
func SkyAt(sunElev float64) Sky {
	switch {
	case sunElev < -12:
		return Dark
	case sunElev < -6:
		return Twilight
	default:
		return Bright
	}
}

// Evaluate computes the verdict for integer lat/lon (callers round to 1°).
func Evaluate(o parse.Ovation, lat, lon int, now time.Time) Verdict {
	v := Verdict{
		Lat: lat, Lon: lon, Basis: "modeled", Model: "NOAA OVATION Prime",
		ObservedAt: o.ObservationTime, ForecastFor: o.ForecastTime, ComputedAt: now.UTC(),
	}
	dir := 1
	v.Hemisphere = "north"
	if lat < 0 {
		dir, v.Hemisphere = -1, "south"
	}
	v.Overhead = int(o.At(lon, lat))
	for dLat := 1; dLat <= HorizonReachDeg; dLat++ {
		la := lat + dir*dLat
		if la > 90 || la < -90 {
			break
		}
		for dLon := -HorizonLonDeg; dLon <= HorizonLonDeg; dLon++ {
			if p := int(o.At(lon+dLon, la)); p > v.Horizon {
				v.Horizon = p
			}
		}
	}

	switch {
	case v.Overhead >= OverheadLikely:
		v.Activity, v.Where = Likely, "overhead"
	case v.Overhead >= OverheadPossible:
		v.Activity, v.Where = Possible, "overhead"
	case v.Horizon >= HorizonPossible:
		v.Activity, v.Where = Possible, "horizon"
	case v.Horizon >= HorizonLow:
		v.Activity, v.Where = Low, "horizon"
	case v.Overhead >= OverheadLow:
		v.Activity, v.Where = Low, "overhead"
	default:
		v.Activity, v.Where = Unlikely, "none"
	}

	v.SunElevation = math.Round(SunElevation(now, float64(lat), float64(lon))*10) / 10
	v.Sky = SkyAt(v.SunElevation)
	v.Level = v.Activity
	switch {
	case v.Sky == Bright && v.Activity != Unlikely:
		v.Level = NotNow
	case v.Sky == Twilight && v.Activity == Low:
		v.Level = Unlikely // faint aurora won't show in twilight
	}
	v.Headline, v.Reason = describe(v)
	return v
}

func describe(v Verdict) (string, string) {
	horizon, compass := "northern", "north"
	if v.Hemisphere == "south" {
		horizon, compass = "southern", "south"
	}
	model := fmt.Sprintf("The model gives a %d%% chance of aurora overhead here", v.Overhead)
	near := fmt.Sprintf("and up to %d%% within ~550 km toward the %s horizon", v.Horizon, horizon)
	switch v.Level {
	case NotNow:
		return "Too bright to see aurora right now",
			fmt.Sprintf("Aurora activity is %s near you, but the Sun is %.0f° relative to the horizon. Check again after dark.", v.Activity, v.SunElevation)
	case Likely:
		return "Aurora likely overhead", model + " " + near + ". Get somewhere dark and look up."
	case Possible:
		if v.Where == "horizon" {
			return "Aurora possible low on the " + horizon + " horizon",
				model + " " + near + ". Find a dark spot with a clear view " + compass + "."
		}
		return "Aurora possible overhead", model + " " + near + "."
	case Low:
		return "Small chance — watch the " + horizon + " horizon", model + " " + near + ". A camera may pick up what eyes can't."
	default:
		why := model + " " + near + "."
		if v.Sky == Twilight && v.Activity == Low {
			why += " Twilight would wash out faint aurora anyway."
		}
		return "Aurora unlikely right now", why
	}
}
