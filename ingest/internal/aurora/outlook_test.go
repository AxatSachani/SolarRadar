package aurora

import (
	"os"
	"testing"
	"time"

	"solarradar/ingest/internal/parse"
)

func TestMoonPhases(t *testing.T) {
	// Full moon 2026-11-24 ~14:5x UTC; new moon 2026-12-09 ~00:5x UTC.
	full := MoonAt(time.Date(2026, 11, 24, 15, 0, 0, 0, time.UTC), 52, 0)
	if full.Illumination < 0.98 || MoonPhaseName(full) != "full moon" {
		t.Errorf("full moon: %+v %s", full, MoonPhaseName(full))
	}
	newm := MoonAt(time.Date(2026, 12, 9, 1, 0, 0, 0, time.UTC), 52, 0)
	if newm.Illumination > 0.02 || MoonPhaseName(newm) != "new moon" {
		t.Errorf("new moon: %+v", newm)
	}
	// A week after new: about half lit and waxing.
	q := MoonAt(time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC), 52, 0)
	if q.Illumination < 0.35 || q.Illumination > 0.7 || !q.Waxing {
		t.Errorf("first quarter-ish: %+v", q)
	}
	// Full moon is opposite the Sun: high around local midnight, below the
	// horizon around local noon (London, lon 0).
	if m := MoonAt(time.Date(2026, 11, 25, 0, 0, 0, 0, time.UTC), 51.5, 0); m.Altitude < 40 {
		t.Errorf("full moon at midnight should be high: %+v", m)
	}
	if m := MoonAt(time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC), 51.5, 0); m.Altitude > 0 {
		t.Errorf("full moon at noon should be down: %+v", m)
	}
	// Full moon at local midnight is due south from London (azimuth ~180°).
	if m := MoonAt(time.Date(2026, 11, 25, 0, 0, 0, 0, time.UTC), 51.5, 0); m.Azimuth < 160 || m.Azimuth > 200 {
		t.Errorf("midnight full moon azimuth: %+v", m)
	}
	// Sun: due south at local noon, rising in the east in the morning.
	if _, az := SunPosition(time.Date(2026, 11, 25, 11, 47, 0, 0, time.UTC), 51.5, 0); az < 177 || az > 183 {
		t.Errorf("noon sun azimuth %v", az)
	}
	if _, az := SunPosition(time.Date(2026, 11, 25, 8, 0, 0, 0, time.UTC), 51.5, 0); az < 110 || az > 140 {
		t.Errorf("morning sun azimuth %v", az)
	}
}

func TestGeomagneticLatitudeAndKpNeeded(t *testing.T) {
	cases := []struct {
		name     string
		lat, lon float64
		lo, hi   float64 // expected |geomagnetic latitude|
		kpLo     float64
		kpHi     float64
	}{
		// Well-known aurora-chaser rules of thumb: Tromsø any night, Scotland
		// ~Kp 4–5, London / Seattle / Minneapolis ~Kp 6–7.
		{"Tromsø", 69.6, 19, 66, 68.5, 0, 0.34},
		{"Edinburgh", 56, -3, 57, 59.5, 3.3, 5},
		{"London", 51.5, 0, 52.5, 55, 5.7, 7},
		{"Minneapolis", 45, -93, 53, 56, 5.3, 6.8},
		{"Seattle", 47.6, -122.3, 52, 55, 5.7, 7.3},
		{"Moscow", 55.8, 37.6, 50, 53, 6.7, 8.4}, // same latitude as Edinburgh, far worse
	}
	for _, c := range cases {
		gm := GeomagneticLatitude(c.lat, c.lon)
		if gm < c.lo || gm > c.hi {
			t.Errorf("%s: geomagnetic lat %.2f not in [%v,%v]", c.name, gm, c.lo, c.hi)
		}
		k, ok := KpNeeded(gm)
		if !ok || k < c.kpLo || k > c.kpHi {
			t.Errorf("%s: Kp needed %.2f (ok=%v) not in [%v,%v]", c.name, k, ok, c.kpLo, c.kpHi)
		}
	}
	if gm := GeomagneticLatitude(DipolePoleLat, DipolePoleLon); gm < 89.99 {
		t.Errorf("dipole pole: %v", gm)
	}
	if _, ok := KpNeeded(GeomagneticLatitude(23, 72.6)); ok {
		t.Errorf("Ahmedabad should be beyond Kp 9 by the rule of thumb")
	}
}

func TestLevelFor(t *testing.T) {
	cases := []struct {
		kp, need float64
		want     OutlookLevel
	}{{7, 6, OutGood}, {6.33, 6, OutPossible}, {5.33, 6, OutCamera}, {4.67, 6, OutUnlikely}}
	for _, c := range cases {
		if got := LevelFor(c.kp, c.need, true); got != c.want {
			t.Errorf("kp %v need %v = %s, want %s", c.kp, c.need, got, c.want)
		}
	}
	if LevelFor(9, 9, false) != OutUnlikely {
		t.Errorf("unreachable must be unlikely")
	}
}

func TestOutlookOnRealForecast(t *testing.T) {
	b, err := os.ReadFile("../parse/testdata/kp_forecast.json")
	if err != nil {
		t.Fatal(err)
	}
	r, err := parse.ParseKpForecast(b)
	if err != nil {
		t.Fatal(err)
	}
	pts := r.Data.(parse.KpSeries).Points
	now := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)

	// Tromsø in late November: long nights, Kp ~0 needed → every night has
	// darkness and a non-unlikely best window.
	o := BuildOutlook(pts, 70, 19, now)
	if len(o.Nights) < 3 {
		t.Fatalf("expected ≥3 nights, got %d", len(o.Nights))
	}
	for _, n := range o.Nights {
		if n.NoDarkness || n.DarkStart == nil || n.Best == nil || n.Best.Level == OutUnlikely {
			t.Errorf("Tromsø night %s: %+v", n.Date, n)
		}
		if n.DarkHours > 24 || n.DarkHours <= 0 {
			t.Errorf("dark hours %v", n.DarkHours)
		}
		for _, bin := range n.Bins {
			if !bin.End.After(now) || bin.Kind == "" {
				t.Errorf("bin %+v", bin)
			}
			if bin.DarkMinutes == 0 && bin.Level != OutDaylight {
				t.Errorf("daylight bin with level %s", bin.Level)
			}
		}
	}
	// Bins never pretend: every bin's Kp is a value from NOAA's product.
	seen := map[time.Time]float64{}
	for _, p := range pts {
		seen[p.Time] = p.Kp
	}
	for _, n := range o.Nights {
		for _, bin := range n.Bins {
			if kp, ok := seen[bin.Start]; !ok || kp != bin.Kp {
				t.Errorf("bin Kp %v at %v not from NOAA", bin.Kp, bin.Start)
			}
		}
	}

	// Ahmedabad: unreachable → nothing better than unlikely, ever.
	for _, n := range BuildOutlook(pts, 23, 73, now).Nights {
		if n.Level != OutUnlikely && n.Level != OutDaylight {
			t.Errorf("Ahmedabad night %s level %s", n.Date, n.Level)
		}
	}

	// Summer at the pole (no darkness): sanity of the noDarkness flag using June.
	june := time.Date(2026, 6, 21, 0, 0, 0, 0, time.UTC)
	fake := []parse.KpPoint{{Time: june, Kp: 5, Kind: parse.KpPredicted, BinMinutes: 180}}
	sum := BuildOutlook(fake, 70, 19, june)
	if len(sum.Nights) != 1 || !sum.Nights[0].NoDarkness || sum.Nights[0].Level != OutDaylight {
		t.Errorf("midnight sun: %+v", sum.Nights)
	}
}

func TestBuildMonth(t *testing.T) {
	now := time.Date(2026, 11, 25, 12, 0, 0, 0, time.UTC)
	days := []struct {
		Date  string
		MaxKp float64
	}{{"2026-11-27", 5}, {"2026-12-09", 5}, {"2026-12-10", 2}}
	m := BuildMonth(days, 56, -3, now) // Edinburgh: needs ~Kp 4.3
	if len(m) != 3 || m[0].Level != OutPossible || m[2].Level != OutUnlikely {
		t.Fatalf("levels: %+v", m)
	}
	// Dec 9 is new moon, Nov 27 near full: same Kp, so the dark-moon night scores higher.
	if m[1].MoonIllum > 0.05 || m[0].MoonIllum < 0.7 || m[1].Score <= m[0].Score {
		t.Errorf("moon ranking: %+v vs %+v", m[0], m[1])
	}
	if m[0].DarkHours < 10 || m[0].DarkHours > 16 {
		t.Errorf("Edinburgh late-Nov darkness %v h", m[0].DarkHours)
	}
	// Midnight sun: no darkness → daylight, score 0.
	j := BuildMonth([]struct {
		Date  string
		MaxKp float64
	}{{"2026-06-21", 7}}, 70, 19, time.Date(2026, 6, 20, 0, 0, 0, 0, time.UTC))
	if j[0].Level != OutDaylight || j[0].Score != 0 {
		t.Errorf("midnight sun: %+v", j[0])
	}
}

// The morning after: a night whose darkness has ended must not appear as
// "tonight" (it used to, as a NoDarkness stub, until local noon).
func TestOutlookDropsFinishedNight(t *testing.T) {
	b, err := os.ReadFile("../parse/testdata/kp_forecast.json")
	if err != nil {
		t.Fatal(err)
	}
	r, err := parse.ParseKpForecast(b)
	if err != nil {
		t.Fatal(err)
	}
	pts := r.Data.(parse.KpSeries).Points
	// 55°N 105°E at 04:00 UTC is ~11:00 local solar time: dawn has passed,
	// local noon hasn't.
	now := time.Date(2026, 11, 26, 4, 0, 0, 0, time.UTC)
	o := BuildOutlook(pts, 55, 105, now)
	if len(o.Nights) == 0 {
		t.Fatal("no nights")
	}
	n0 := o.Nights[0]
	if n0.NoDarkness || n0.DarkStart == nil || !n0.DarkStart.After(now) {
		t.Fatalf("Nights[0] should be the coming night, got %+v", n0)
	}
	// Polar day stays a real NoDarkness night: 78°N in June.
	june := time.Date(2026, 6, 20, 12, 0, 0, 0, time.UTC)
	var jpts []parse.KpPoint
	for i := 0; i < 24; i++ {
		jpts = append(jpts, parse.KpPoint{Time: june.Add(time.Duration(i*3) * time.Hour), Kp: 3, Kind: parse.KpKind("predicted"), BinMinutes: 180})
	}
	po := BuildOutlook(jpts, 78, 15, june)
	if len(po.Nights) == 0 || !po.Nights[0].NoDarkness {
		t.Fatalf("polar day should report NoDarkness: %+v", po.Nights)
	}
}
