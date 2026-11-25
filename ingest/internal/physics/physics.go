// Package physics derives standard space-physics quantities from MEASURED
// solar wind values. Every function is a published formula applied to real
// inputs; nothing here fills gaps or guesses missing values (CLAUDE.md §2.1).
// Callers pass only values that exist; a missing input yields no output.
package physics

import (
	"math"
	"time"

	"solarradar/ingest/internal/parse"
)

// L1DistanceKm is the approximate Sun–Earth L1 distance from Earth where the
// real-time solar wind monitors sit. Real halo orbits vary by a few percent,
// so propagation times derived from it are labeled approximate ("≈") in the UI.
const L1DistanceKm = 1.5e6

// ProtonMassKg times 1e6 (cm⁻³→m⁻³) times 1e6 ((km/s)²→(m/s)²) times 1e9 (Pa→nPa).
const pressureFactor = 1.6726e-27 * 1e6 * 1e6 * 1e9

// DynamicPressure returns solar wind ram pressure in nPa: P = m_p · n · v².
// Typical quiet values are 1–3 nPa; >10 nPa compresses the magnetosphere hard.
func DynamicPressure(densityCm3, speedKms float64) float64 {
	return pressureFactor * densityCm3 * speedKms * speedKms
}

// L1Delay is the approximate travel time of the measured plasma from L1 to
// Earth's bow shock at the measured speed.
func L1Delay(speedKms float64) time.Duration {
	if speedKms <= 0 {
		return 0
	}
	return time.Duration(L1DistanceKm / speedKms * float64(time.Second))
}

// ClockAngle is the IMF clock angle in degrees, 0 = due north, 180 = due
// south, measured in the GSM y–z plane: θ = atan2(By, Bz), folded to 0..180.
func ClockAngle(by, bz float64) float64 {
	return math.Abs(math.Atan2(by, bz) * 180 / math.Pi)
}

// NewellCoupling is the Newell et al. (2007, JGR 112, A01206) solar wind –
// magnetosphere coupling function dΦ_MP/dt = v^(4/3) · B_T^(2/3) · sin^(8/3)(θ/2),
// with v in km/s, B_T = sqrt(By²+Bz²) in nT. Reported in units of 1e3
// (km/s)^(4/3) nT^(2/3) ("kNewell"); quiet times are ~0–3, storms 10+.
func NewellCoupling(speedKms, by, bz float64) float64 {
	bt := math.Hypot(by, bz)
	theta := math.Atan2(by, bz) // signed; sin(θ/2)^(8/3) uses |…|
	s := math.Abs(math.Sin(theta / 2))
	return math.Pow(speedKms, 4.0/3) * math.Pow(bt, 2.0/3) * math.Pow(s, 8.0/3) / 1e3
}

// SouthwardRun describes how long the IMF has pointed south (Bz < 0) up to
// the newest measurement. Sustained southward Bz is the single best
// short-term predictor of substorms and aurora.
type SouthwardRun struct {
	Minutes int        `json:"minutes"` // 0 if the newest Bz is northward
	Since   *time.Time `json:"since"`   // null when not southward
	MeanBz  float64    `json:"meanBz"`  // over the run (nT); 0 if Minutes == 0
	MinBz   float64    `json:"minBz"`   // most southward value in the run
}

// MaxGap is the longest data gap the southward run may bridge. Longer gaps
// end the run: we never claim Bz stayed south across minutes we didn't see.
const MaxGap = 3 * time.Minute

// Southward walks back from the newest Bz while it stays negative.
func Southward(pts []parse.MagPoint) SouthwardRun {
	var run SouthwardRun
	var sum float64
	var n int
	var prev time.Time
	for i := len(pts) - 1; i >= 0; i-- {
		p := pts[i]
		if p.BzGSM == nil {
			continue
		}
		if !prev.IsZero() && prev.Sub(p.Time) > MaxGap {
			break
		}
		if *p.BzGSM >= 0 {
			break
		}
		if n == 0 || *p.BzGSM < run.MinBz {
			run.MinBz = *p.BzGSM
		}
		sum += *p.BzGSM
		n++
		t := p.Time
		run.Since = &t
		prev = p.Time
	}
	if n > 0 {
		newest := lastBzTime(pts)
		run.Minutes = int(newest.Sub(*run.Since).Minutes()) + 1
		run.MeanBz = math.Round(sum/float64(n)*10) / 10
	}
	return run
}

func lastBzTime(pts []parse.MagPoint) time.Time {
	for i := len(pts) - 1; i >= 0; i-- {
		if pts[i].BzGSM != nil {
			return pts[i].Time
		}
	}
	return time.Time{}
}

// Mean returns the mean of the non-nil values of get() over points with
// time in (to-window, to], and how many values went in. n == 0 means no data.
func Mean[T any](pts []T, at func(T) time.Time, get func(T) *float64, to time.Time, window time.Duration) (float64, int) {
	var sum float64
	n := 0
	from := to.Add(-window)
	for _, p := range pts {
		t := at(p)
		if !t.After(from) || t.After(to) {
			continue
		}
		if v := get(p); v != nil {
			sum += *v
			n++
		}
	}
	if n == 0 {
		return 0, 0
	}
	return sum / float64(n), n
}
