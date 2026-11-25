package physics

import (
	"math"
	"testing"
	"time"

	"solarradar/ingest/internal/parse"
)

func near(a, b, tol float64) bool { return math.Abs(a-b) <= tol }
func f(v float64) *float64        { return &v }

func TestDynamicPressure(t *testing.T) {
	// n = 5 cm⁻³, v = 400 km/s → 1.6726e-27·5e6·(4e5)² = 1.338e-9 Pa = 1.34 nPa.
	if p := DynamicPressure(5, 400); !near(p, 1.338, 0.001) {
		t.Errorf("pressure = %v", p)
	}
}

func TestL1Delay(t *testing.T) {
	// 1.5e6 km at 400 km/s = 3750 s = 62.5 min; at 750 km/s half that.
	if d := L1Delay(400); d != 3750*time.Second {
		t.Errorf("delay = %v", d)
	}
	if d := L1Delay(750); d != 2000*time.Second {
		t.Errorf("delay = %v", d)
	}
	if L1Delay(0) != 0 {
		t.Errorf("zero speed must not divide")
	}
}

func TestClockAngleAndCoupling(t *testing.T) {
	if a := ClockAngle(0, 5); !near(a, 0, 1e-9) {
		t.Errorf("north = %v", a)
	}
	if a := ClockAngle(0, -5); !near(a, 180, 1e-9) {
		t.Errorf("south = %v", a)
	}
	if a := ClockAngle(-5, 0); !near(a, 90, 1e-9) {
		t.Errorf("dawnward = %v", a)
	}
	// Purely northward IMF couples ~nothing; southward couples most.
	if c := NewellCoupling(400, 0, 5); c > 1e-9 {
		t.Errorf("northward coupling = %v", c)
	}
	// v=400, Bt=5, θ=180: 400^(4/3)·5^(2/3)·1 = 2947.2·2.924 = 8618 → 8.62 k.
	if c := NewellCoupling(400, 0, -5); !near(c, 8.618, 0.01) {
		t.Errorf("southward coupling = %v", c)
	}
	// By-only (θ = 90°): sin(45°)^(8/3) = 0.397 of the southward value.
	if c := NewellCoupling(400, 5, 0); !near(c, 8.618*math.Pow(math.Sqrt2/2, 8.0/3), 0.01) {
		t.Errorf("dawn-dusk coupling = %v", c)
	}
}

func TestSouthwardRun(t *testing.T) {
	t0 := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	mk := func(min int, bz *float64) parse.MagPoint {
		return parse.MagPoint{Time: t0.Add(time.Duration(min) * time.Minute), BzGSM: bz}
	}
	pts := []parse.MagPoint{mk(0, f(2)), mk(1, f(-1)), mk(2, f(-4)), mk(3, nil), mk(4, f(-3)), mk(5, f(-2))}
	r := Southward(pts)
	if r.Minutes != 5 || r.Since == nil || !r.Since.Equal(t0.Add(time.Minute)) || r.MinBz != -4 || r.MeanBz != -2.5 {
		t.Errorf("run = %+v", r)
	}
	// Newest northward → no run.
	if r := Southward(append(pts, mk(6, f(0.5)))); r.Minutes != 0 || r.Since != nil {
		t.Errorf("northward newest: %+v", r)
	}
	// A gap longer than MaxGap ends the run: we don't claim unseen minutes.
	gap := []parse.MagPoint{mk(0, f(-5)), mk(10, f(-2)), mk(11, f(-2))}
	if r := Southward(gap); r.Minutes != 2 {
		t.Errorf("gap run = %+v", r)
	}
}

func TestMean(t *testing.T) {
	t0 := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	pts := []parse.MagPoint{{Time: t0, BzGSM: f(-10)}, {Time: t0.Add(20 * time.Minute), BzGSM: f(-2)}, {Time: t0.Add(30 * time.Minute), BzGSM: nil}, {Time: t0.Add(40 * time.Minute), BzGSM: f(-4)}}
	m, n := Mean(pts, func(p parse.MagPoint) time.Time { return p.Time }, func(p parse.MagPoint) *float64 { return p.BzGSM }, t0.Add(40*time.Minute), 30*time.Minute)
	if n != 2 || m != -3 {
		t.Errorf("mean = %v n=%d", m, n)
	}
}

func TestLatestShock(t *testing.T) {
	t0 := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	var wind []parse.WindPoint
	var mag []parse.MagPoint
	for m := 0; m < 60; m++ {
		v, n, b := 400.0, 4.0, 5.0
		if m >= 30 { // shock at 18:30: +120 km/s, density ×2.5, field ×2
			v, n, b = 520, 10, 10
		}
		v += float64(m%3) - 1 // a little noise
		ts := t0.Add(time.Duration(m) * time.Minute)
		wind = append(wind, parse.WindPoint{Time: ts, Speed: f(v), Density: f(n)})
		mag = append(mag, parse.MagPoint{Time: ts, Bt: f(b)})
	}
	sh := LatestShock(wind, mag)
	// Onset within a minute of the true jump (18:30) is the precision we need.
	if sh == nil || sh.Time.Sub(t0.Add(30*time.Minute)).Abs() > time.Minute || sh.SpeedAfter-sh.SpeedBefore < 100 || sh.DensityRatio < 2 {
		t.Fatalf("shock = %+v", sh)
	}
	if !sh.ArrivesAt.After(sh.Time) {
		t.Errorf("arrival before detection")
	}
	// A speed-only change (no compression) is not a shock.
	var w2 []parse.WindPoint
	var m2 []parse.MagPoint
	for m := 0; m < 60; m++ {
		v := 400.0
		if m >= 30 {
			v = 520
		}
		ts := t0.Add(time.Duration(m) * time.Minute)
		w2 = append(w2, parse.WindPoint{Time: ts, Speed: f(v), Density: f(4)})
		m2 = append(m2, parse.MagPoint{Time: ts, Bt: f(5)})
	}
	if LatestShock(w2, m2) != nil {
		t.Errorf("speed-only change flagged as a shock")
	}
	// The real (quiet) fixture has no shock.
}
