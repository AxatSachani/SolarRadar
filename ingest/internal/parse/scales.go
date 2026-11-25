package parse

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"time"
)

// ScaleDay is one entry of NOAA's R (radio blackout), S (radiation storm) and
// G (geomagnetic storm) scales. Offset -1 = yesterday, 0 = now, 1..3 = forecast.
// Current/past days carry observed levels; forecast days carry probabilities
// for R/S and a predicted level for G.
type ScaleDay struct {
	Offset  int       `json:"offset"`
	Time    time.Time `json:"time"`
	R       *int      `json:"r,omitempty"`
	S       *int      `json:"s,omitempty"`
	G       *int      `json:"g,omitempty"`
	GText   string    `json:"gText,omitempty"`
	RMinorP *int      `json:"rMinorProb,omitempty"` // % chance of R1–R2
	RMajorP *int      `json:"rMajorProb,omitempty"` // % chance of R3+
	SProb   *int      `json:"sProb,omitempty"`      // % chance of S1+
}

type Scales struct {
	Days []ScaleDay `json:"days"` // sorted by Offset
}

// Day returns the entry for an offset.
func (s Scales) Day(offset int) (ScaleDay, bool) {
	for _, d := range s.Days {
		if d.Offset == offset {
			return d, true
		}
	}
	return ScaleDay{}, false
}

// atoiBounded parses NOAA's string numbers ("0", "1", null) within [lo, hi].
func atoiBounded(s *string, lo, hi int) *int {
	if s == nil {
		return nil
	}
	v, err := strconv.Atoi(*s)
	if err != nil || v < lo || v > hi {
		return nil
	}
	return &v
}

// ParseScales parses products/noaa-scales.json.
func ParseScales(b []byte) (Result, error) {
	type rs struct {
		Scale     *string `json:"Scale"`
		Text      *string `json:"Text"`
		MinorProb *string `json:"MinorProb"`
		MajorProb *string `json:"MajorProb"`
		Prob      *string `json:"Prob"`
	}
	var raw map[string]struct {
		DateStamp string `json:"DateStamp"`
		TimeStamp string `json:"TimeStamp"`
		R         rs     `json:"R"`
		S         rs     `json:"S"`
		G         rs     `json:"G"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return Result{}, fmt.Errorf("scales: %w", err)
	}
	var days []ScaleDay
	for k, v := range raw {
		off, err := strconv.Atoi(k)
		if err != nil || off < -1 || off > 7 {
			continue
		}
		t, err := ParseTime(v.DateStamp + "T" + v.TimeStamp)
		if err != nil {
			continue
		}
		d := ScaleDay{
			Offset:  off,
			Time:    t,
			R:       atoiBounded(v.R.Scale, 0, 5),
			S:       atoiBounded(v.S.Scale, 0, 5),
			G:       atoiBounded(v.G.Scale, 0, 5),
			RMinorP: atoiBounded(v.R.MinorProb, 0, 100),
			RMajorP: atoiBounded(v.R.MajorProb, 0, 100),
			SProb:   atoiBounded(v.S.Prob, 0, 100),
		}
		if v.G.Text != nil {
			d.GText = *v.G.Text
		}
		days = append(days, d)
	}
	sort.Slice(days, func(i, j int) bool { return days[i].Offset < days[j].Offset })
	s := Scales{Days: days}
	now, ok := s.Day(0)
	if !ok {
		return Result{}, fmt.Errorf("scales: no current-day (offset 0) entry: %w", ErrNoValidData)
	}
	return Result{Data: s, DataTime: now.Time}, nil
}
