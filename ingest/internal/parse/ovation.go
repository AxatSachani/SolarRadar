package parse

import (
	"encoding/json"
	"fmt"
	"math"
	"time"
)

const (
	OvationLons  = 360 // 0..359
	OvationLats  = 181 // -90..90
	OvationCells = OvationLons * OvationLats
)

// Ovation is NOAA's OVATION Prime short-term (~30–90 min) aurora forecast:
// the modeled probability (0–100) of visible aurora OVERHEAD in each 1° cell.
type Ovation struct {
	ObservationTime time.Time `json:"observationTime"`
	ForecastTime    time.Time `json:"forecastTime"`
	// Grid[lonIdx*181 + (lat+90)] = probability. Not serialized by default
	// (65k values); the API exposes it separately.
	Grid []uint8 `json:"-"`
}

// Index returns the grid index for integer lon (any value, wrapped) and lat (-90..90).
func OvationIndex(lon, lat int) int {
	lon = ((lon % 360) + 360) % 360
	return lon*OvationLats + (lat + 90)
}

// At returns the probability at integer lon/lat.
func (o Ovation) At(lon, lat int) uint8 {
	if lat < -90 || lat > 90 {
		return 0
	}
	return o.Grid[OvationIndex(lon, lat)]
}

// ParseOvation parses json/ovation_aurora_latest.json.
// Each cell is placed by its OWN [lon, lat], and every cell must appear exactly
// once — if NOAA ever changes resolution or ordering this fails loudly instead
// of silently misplacing the aurora oval.
func ParseOvation(b []byte) (Result, error) {
	var raw struct {
		Observation string       `json:"Observation Time"`
		Forecast    string       `json:"Forecast Time"`
		Coordinates [][3]float64 `json:"coordinates"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return Result{}, fmt.Errorf("ovation: %w", err)
	}
	obs, err := ParseTime(raw.Observation)
	if err != nil {
		return Result{}, fmt.Errorf("ovation observation time: %w", err)
	}
	fc, err := ParseTime(raw.Forecast)
	if err != nil {
		return Result{}, fmt.Errorf("ovation forecast time: %w", err)
	}
	if len(raw.Coordinates) != OvationCells {
		return Result{}, fmt.Errorf("ovation: expected %d cells, got %d", OvationCells, len(raw.Coordinates))
	}
	grid := make([]uint8, OvationCells)
	seen := make([]bool, OvationCells)
	for _, c := range raw.Coordinates {
		lon, lat, p := c[0], c[1], c[2]
		if lon != math.Trunc(lon) || lat != math.Trunc(lat) || !inRange(lon, 0, 359) || !inRange(lat, -90, 90) {
			return Result{}, fmt.Errorf("ovation: unexpected cell coordinate [%v, %v]", lon, lat)
		}
		if !inRange(p, 0, 100) {
			return Result{}, fmt.Errorf("ovation: probability %v out of range at [%v, %v]", p, lon, lat)
		}
		i := OvationIndex(int(lon), int(lat))
		if seen[i] {
			return Result{}, fmt.Errorf("ovation: duplicate cell [%v, %v]", lon, lat)
		}
		seen[i] = true
		grid[i] = uint8(math.Round(p))
	}
	// DataTime is the OBSERVATION time: the age of the solar wind that drove the model.
	return Result{Data: Ovation{ObservationTime: obs, ForecastTime: fc, Grid: grid}, DataTime: obs}, nil
}
