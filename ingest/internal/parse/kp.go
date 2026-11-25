package parse

import (
	"encoding/json"
	"fmt"
	"sort"
	"time"
)

// KpKind distinguishes measured from modeled Kp (CLAUDE.md §2.6).
type KpKind string

const (
	KpObserved  KpKind = "observed"
	KpEstimated KpKind = "estimated"
	KpPredicted KpKind = "predicted"
)

// KpPoint is one Kp value. For 3-hour products Time is the START of the bin.
type KpPoint struct {
	Time       time.Time `json:"time"`
	Kp         float64   `json:"kp"`
	Kind       KpKind    `json:"kind"`
	NOAAScale  string    `json:"noaaScale,omitempty"` // e.g. "G1" on forecast rows
	BinMinutes int       `json:"binMinutes"`
}

// KpSeries is a time-ordered (oldest first) list of Kp points.
type KpSeries struct {
	Points []KpPoint `json:"points"`
}

// Latest returns the newest point whose kind is in kinds (any kind if empty).
func (s KpSeries) Latest(kinds ...KpKind) (KpPoint, bool) {
	for i := len(s.Points) - 1; i >= 0; i-- {
		p := s.Points[i]
		if len(kinds) == 0 {
			return p, true
		}
		for _, k := range kinds {
			if p.Kind == k {
				return p, true
			}
		}
	}
	return KpPoint{}, false
}

func finishKp(points []KpPoint, rejected int, dataTimeKinds ...KpKind) (Result, error) {
	if len(points) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(points, func(i, j int) bool { return points[i].Time.Before(points[j].Time) })
	s := KpSeries{Points: points}
	// DataTime is the newest *non-predicted* point: a fresh forecast must not
	// make stale observations look fresh.
	var dt time.Time
	if p, ok := s.Latest(dataTimeKinds...); ok {
		dt = p.Time
	}
	return Result{Data: s, DataTime: dt, Rejected: rejected}, nil
}

// ParseKp3h parses products/noaa-planetary-k-index.json (observed 3-hour Kp).
func ParseKp3h(b []byte) (Result, error) {
	var rows []struct {
		TimeTag string   `json:"time_tag"`
		Kp      *float64 `json:"Kp"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("kp_3h: %w", err)
	}
	var pts []KpPoint
	rej := 0
	for _, r := range rows {
		t, err := ParseTime(r.TimeTag)
		if err != nil || r.Kp == nil || !inRange(*r.Kp, KpMin, KpMax) {
			rej++
			continue
		}
		pts = append(pts, KpPoint{Time: t, Kp: *r.Kp, Kind: KpObserved, BinMinutes: 180})
	}
	return finishKp(pts, rej)
}

// ParseKpForecast parses products/noaa-planetary-k-index-forecast.json
// (observed + estimated + predicted 3-hour Kp).
func ParseKpForecast(b []byte) (Result, error) {
	var rows []struct {
		TimeTag   string   `json:"time_tag"`
		Kp        *float64 `json:"kp"`
		Observed  string   `json:"observed"`
		NOAAScale *string  `json:"noaa_scale"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("kp_forecast: %w", err)
	}
	var pts []KpPoint
	rej := 0
	for _, r := range rows {
		t, err := ParseTime(r.TimeTag)
		kind := KpKind(r.Observed)
		if err != nil || r.Kp == nil || !inRange(*r.Kp, KpMin, KpMax) ||
			(kind != KpObserved && kind != KpEstimated && kind != KpPredicted) {
			rej++
			continue
		}
		p := KpPoint{Time: t, Kp: *r.Kp, Kind: kind, BinMinutes: 180}
		if r.NOAAScale != nil {
			p.NOAAScale = *r.NOAAScale
		}
		pts = append(pts, p)
	}
	// Freshness keys off OBSERVED bins only: NOAA labels the current and even the
	// next (future) 3-hour bin "estimated", so an estimated bin's time can be
	// hours ahead of now and would make stale data look fresh.
	return finishKp(pts, rej, KpObserved)
}

// ParseKp1m parses json/planetary_k_index_1m.json (1-minute ESTIMATED Kp).
func ParseKp1m(b []byte) (Result, error) {
	var rows []struct {
		TimeTag     string   `json:"time_tag"`
		EstimatedKp *float64 `json:"estimated_kp"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("kp_1m: %w", err)
	}
	var pts []KpPoint
	rej := 0
	for _, r := range rows {
		t, err := ParseTime(r.TimeTag)
		if err != nil || r.EstimatedKp == nil || !inRange(*r.EstimatedKp, KpMin, KpMax) {
			rej++
			continue
		}
		pts = append(pts, KpPoint{Time: t, Kp: *r.EstimatedKp, Kind: KpEstimated, BinMinutes: 1})
	}
	return finishKp(pts, rej)
}
