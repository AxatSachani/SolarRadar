package aurora

import (
	"math"
	"time"

	"solarradar/ingest/internal/parse"
)

// The outlook answers "which of the next three nights, and when, should I go
// out?" for one place. It combines three things, each labeled in the UI:
//   - NOAA's 3-hour Kp forecast (observed / estimated / predicted, as NOAA labels it)
//   - darkness at the place (computed Sun elevation; dark = below −12°)
//   - the Kp this place typically needs (KpNeeded, a documented rule of thumb)
// plus the Moon, which washes out faint aurora. It is a planning aid, not a
// nowcast: the OVATION verdict remains the "right now" answer.

// OutlookLevel orders the planning chance, best first.
type OutlookLevel string

const (
	OutGood     OutlookLevel = "good"     // forecast Kp ≥ needed + 1
	OutPossible OutlookLevel = "possible" // forecast Kp ≥ needed
	OutCamera   OutlookLevel = "camera"   // within 1 Kp below needed: camera / lucky
	OutUnlikely OutlookLevel = "unlikely"
	OutDaylight OutlookLevel = "daylight" // no darkness in this bin
)

var levelRank = map[OutlookLevel]int{OutGood: 4, OutPossible: 3, OutCamera: 2, OutUnlikely: 1, OutDaylight: 0}

// OutlookBin is one NOAA 3-hour Kp bin as seen from the place.
type OutlookBin struct {
	Start       time.Time    `json:"start"`
	End         time.Time    `json:"end"`
	Kp          float64      `json:"kp"`
	Kind        parse.KpKind `json:"kind"`
	NOAAScale   string       `json:"noaaScale,omitempty"`
	DarkMinutes int          `json:"darkMinutes"`
	Level       OutlookLevel `json:"level"`
	Moon        *Moon        `json:"moon,omitempty"` // at the middle of the dark part
}

// Night groups bins by the evening they belong to (local solar date).
type Night struct {
	Date        string       `json:"date"` // local SOLAR date of the evening, YYYY-MM-DD
	DarkStart   *time.Time   `json:"darkStart"`
	DarkEnd     *time.Time   `json:"darkEnd"`
	DarkHours   float64      `json:"darkHours"`
	NoDarkness  bool         `json:"noDarkness"` // Sun never below −12° (summer at high latitude)
	MaxKp       float64      `json:"maxKp"`
	Level       OutlookLevel `json:"level"`
	Best        *OutlookBin  `json:"best"`
	MoonIllum   float64      `json:"moonIllumination"`
	MoonPhase   string       `json:"moonPhase"`
	MoonUpHours float64      `json:"moonUpHours"` // hours of darkness with the Moon above the horizon
	// KpCoveredUntil: NOAA's Kp forecast covers this night only up to here.
	KpCoveredUntil time.Time    `json:"kpCoveredUntil"`
	Bins           []OutlookBin `json:"bins"`
}

type Outlook struct {
	Lat            int     `json:"lat"`
	Lon            int     `json:"lon"`
	GeomagneticLat float64 `json:"geomagneticLat"`
	KpNeeded       float64 `json:"kpNeeded"`
	Reachable      bool    `json:"reachable"` // false: beyond Kp 9 by the rule of thumb
	Basis          string  `json:"basis"`
	Nights         []Night `json:"nights"`
}

const sampleStep = 5 * time.Minute

// LevelFor maps forecast Kp vs. needed Kp to a planning level.
func LevelFor(kp, needed float64, reachable bool) OutlookLevel {
	switch {
	case !reachable:
		return OutUnlikely
	case kp >= needed+1:
		return OutGood
	case kp >= needed:
		return OutPossible
	case kp >= needed-1:
		return OutCamera
	default:
		return OutUnlikely
	}
}

// BuildOutlook evaluates every Kp bin that ends after now, up to 3 days ahead.
func BuildOutlook(kp []parse.KpPoint, lat, lon int, now time.Time) Outlook {
	gm := GeomagneticLatitude(float64(lat), float64(lon))
	need, ok := KpNeeded(gm)
	out := Outlook{
		Lat: lat, Lon: lon, GeomagneticLat: math.Round(gm*10) / 10, KpNeeded: need, Reachable: ok,
		Basis:  "NOAA Kp forecast + computed darkness + rule-of-thumb oval edge |Λ| ≈ 66.5° − 2°·Kp",
		Nights: []Night{},
	}
	horizon := now.Add(72 * time.Hour)
	nights := map[string]*Night{}
	var order []string
	nightKey := func(t time.Time) string {
		// Shift by longitude to local solar time, then back 12 h so a night
		// that crosses midnight belongs to its evening.
		return t.Add(time.Duration(float64(lon)/15*float64(time.Hour)) - 12*time.Hour).UTC().Format("2006-01-02")
	}

	for _, p := range kp {
		start := p.Time
		end := start.Add(time.Duration(p.BinMinutes) * time.Minute)
		if !end.After(now) || !start.Before(horizon) || p.BinMinutes < 60 {
			continue
		}
		from := start
		if from.Before(now) {
			from = now.Truncate(sampleStep)
		}
		// Sample the bin; split it across nights if it straddles local noon.
		type acc struct {
			dark            int
			firstDark, last time.Time
		}
		perNight := map[string]*acc{}
		var keys []string
		for t := from; t.Before(end); t = t.Add(sampleStep) {
			k := nightKey(t)
			a := perNight[k]
			if a == nil {
				a = &acc{}
				perNight[k] = a
				keys = append(keys, k)
			}
			if SunElevation(t, float64(lat), float64(lon)) < -12 {
				if a.dark == 0 {
					a.firstDark = t
				}
				a.dark++
				a.last = t
			}
		}
		for _, k := range keys {
			a := perNight[k]
			n := nights[k]
			if n == nil {
				n = &Night{Date: k, Bins: []OutlookBin{}}
				nights[k] = n
				order = append(order, k)
			}
			b := OutlookBin{Start: start, End: end, Kp: p.Kp, Kind: p.Kind, NOAAScale: p.NOAAScale}
			b.DarkMinutes = a.dark * int(sampleStep/time.Minute)
			if a.dark == 0 {
				b.Level = OutDaylight
			} else {
				b.Level = LevelFor(p.Kp, need, ok)
				mid := a.firstDark.Add(a.last.Sub(a.firstDark) / 2)
				m := MoonAt(mid, float64(lat), float64(lon))
				b.Moon = &m
				if b.Kp > n.MaxKp {
					n.MaxKp = b.Kp
				}
				if n.Best == nil || levelRank[b.Level] > levelRank[n.Best.Level] ||
					(levelRank[b.Level] == levelRank[n.Best.Level] && b.Kp > n.Best.Kp) {
					bb := b
					n.Best = &bb
				}
			}
			n.Bins = append(n.Bins, b)
			if end.After(n.KpCoveredUntil) {
				n.KpCoveredUntil = end
			}
		}
	}

	for _, k := range order {
		n := nights[k]
		// The night's darkness is pure astronomy over the whole night (local
		// solar noon to noon), independent of how far the Kp forecast reaches.
		ds, de, mins, moonUp := nightDarkness(k, float64(lat), float64(lon), now)
		if ds == nil {
			// No darkness left in this night. If it had darkness earlier, the
			// night is over (it's the morning after): drop it, so Nights[0]
			// is always the current or coming night. Only a night with no
			// darkness at all (polar day) is reported as NoDarkness.
			if whole, _, _, _ := nightDarkness(k, float64(lat), float64(lon), time.Time{}); whole != nil {
				continue
			}
		}
		n.DarkStart, n.DarkEnd = ds, de
		n.DarkHours = math.Round(float64(mins)/60*10) / 10
		n.MoonUpHours = math.Round(float64(moonUp)/60*10) / 10
		if n.Best == nil {
			n.NoDarkness = true
			n.Level = OutDaylight
		} else {
			n.Level = n.Best.Level
		}
		// Moon phase at the middle of the night's darkness (or of its bins).
		ref := n.Bins[0].Start
		if n.DarkStart != nil {
			ref = n.DarkStart.Add(n.DarkEnd.Sub(*n.DarkStart) / 2)
		}
		m := MoonAt(ref, float64(lat), float64(lon))
		n.MoonIllum, n.MoonPhase = m.Illumination, MoonPhaseName(m)
		out.Nights = append(out.Nights, *n)
	}
	return out
}

func ptrTime(t time.Time) *time.Time { return &t }

// nightDarkness scans the night of local-solar date `date` (from local solar
// noon to the next) for Sun < −12°, starting no earlier than now. Returns the
// dark window, dark minutes, and minutes of darkness with the Moon up.
func nightDarkness(date string, lat, lon float64, now time.Time) (*time.Time, *time.Time, int, int) {
	d, err := time.ParseInLocation("2006-01-02", date, time.UTC)
	if err != nil {
		return nil, nil, 0, 0
	}
	noon := d.Add(12*time.Hour - time.Duration(lon/15*float64(time.Hour)))
	from := noon
	if now.After(from) {
		from = now.Truncate(sampleStep)
	}
	var start, end *time.Time
	mins, moon := 0, 0
	step := int(sampleStep / time.Minute)
	for t := from; t.Before(noon.Add(24 * time.Hour)); t = t.Add(sampleStep) {
		if SunElevation(t, lat, lon) >= -12 {
			continue
		}
		if start == nil {
			start = ptrTime(t)
		}
		end = ptrTime(t.Add(sampleStep))
		mins += step
		if MoonAt(t, lat, lon).Altitude > 0 {
			moon += step
		}
	}
	return start, end, mins, moon
}

// NextDark returns the current or next period with the Sun below −12°
// within the search window (nil if none: midnight sun / polar twilight).
// If it is dark now, start is now (rounded down to the step).
func NextDark(now time.Time, lat, lon float64, within time.Duration) (*time.Time, *time.Time) {
	var start *time.Time
	t := now.Truncate(sampleStep)
	for end := now.Add(within); t.Before(end); t = t.Add(sampleStep) {
		dark := SunElevation(t, lat, lon) < -12
		if dark && start == nil {
			s := t
			start = &s
		}
		if !dark && start != nil {
			e := t
			return start, &e
		}
	}
	if start != nil { // dark through the end of the window (polar night)
		e := t
		return start, &e
	}
	return nil, nil
}

// MonthNight is one night of the long-range planner: NOAA's 27-day outlook
// (largest Kp per UTC day) against this place's darkness, Moon and Kp needed.
type MonthNight struct {
	Date        string       `json:"date"` // local solar date of the evening
	MaxKp       float64      `json:"maxKp"`
	DarkHours   float64      `json:"darkHours"`
	MoonIllum   float64      `json:"moonIllumination"`
	MoonUpHours float64      `json:"moonUpHours"` // during darkness
	Level       OutlookLevel `json:"level"`       // Kp vs needed, or daylight
	Score       float64      `json:"score"`       // 0–1, for ranking (documented below)
}

// BuildMonth evaluates each outlook day. Score = level weight × darkness
// (hours/12, ≤1) × moon factor (1 − 0.6 × illumination × share of darkness
// with the Moon up). A ranking aid for trip planning, labeled as such.
func BuildMonth(days []struct {
	Date  string
	MaxKp float64
}, lat, lon int, now time.Time) []MonthNight {
	gm := GeomagneticLatitude(float64(lat), float64(lon))
	need, ok := KpNeeded(gm)
	weight := map[OutlookLevel]float64{OutGood: 1, OutPossible: 0.75, OutCamera: 0.4, OutUnlikely: 0.1, OutDaylight: 0}
	var out []MonthNight
	for _, d := range days {
		ds, de, mins, moonUp := nightDarkness(d.Date, float64(lat), float64(lon), now)
		n := MonthNight{Date: d.Date, MaxKp: d.MaxKp, DarkHours: math.Round(float64(mins)/60*10) / 10, MoonUpHours: math.Round(float64(moonUp)/60*10) / 10}
		ref := now
		if ds != nil {
			ref = ds.Add(de.Sub(*ds) / 2)
		} else if t, err := time.ParseInLocation("2006-01-02", d.Date, time.UTC); err == nil {
			ref = t.Add(24*time.Hour - time.Duration(float64(lon)/15*float64(time.Hour)))
		}
		n.MoonIllum = MoonAt(ref, float64(lat), float64(lon)).Illumination
		if mins == 0 {
			n.Level = OutDaylight
		} else {
			n.Level = LevelFor(d.MaxKp, need, ok)
		}
		moonShare := 0.0
		if mins > 0 {
			moonShare = float64(moonUp) / float64(mins)
		}
		n.Score = math.Round(weight[n.Level]*math.Min(1, n.DarkHours/12)*(1-0.6*n.MoonIllum*moonShare)*100) / 100
		out = append(out, n)
	}
	return out
}
