package aurora

import (
	"os"
	"strings"
	"testing"
	"time"

	"solarradar/ingest/internal/parse"
)

func TestSunElevationKnownCases(t *testing.T) {
	cases := []struct {
		name     string
		t        time.Time
		lat, lon float64
		lo, hi   float64
	}{
		// Ahmedabad, local solar noon ≈ 07:10 UTC in late Nov; declination ≈ -20.8°
		// → max elevation ≈ 90 - 23.0 - 20.8 ≈ 46°.
		{"Ahmedabad noon", time.Date(2026, 11, 25, 7, 10, 0, 0, time.UTC), 23.0, 72.6, 44, 48},
		// Tromsø at the December solstice: polar night, Sun just below horizon at noon.
		{"Tromsø polar night", time.Date(2026, 12, 21, 11, 0, 0, 0, time.UTC), 69.65, 18.96, -5, 0},
		// Equator at the March equinox near 12:00 UTC on lon 0: Sun nearly overhead.
		{"Equinox equator", time.Date(2026, 3, 20, 12, 7, 0, 0, time.UTC), 0, 0, 87, 90},
		// Fairbanks, local midnight in winter: deep dark.
		{"Fairbanks midnight", time.Date(2026, 1, 15, 9, 50, 0, 0, time.UTC), 64.8, -147.7, -60, -30},
	}
	for _, c := range cases {
		if e := SunElevation(c.t, c.lat, c.lon); e < c.lo || e > c.hi {
			t.Errorf("%s: elevation %.2f not in [%v, %v]", c.name, e, c.lo, c.hi)
		}
	}
}

func gridWith(cells map[[2]int]uint8) parse.Ovation {
	g := make([]uint8, parse.OvationCells)
	for k, v := range cells {
		g[parse.OvationIndex(k[0], k[1])] = v
	}
	return parse.Ovation{Grid: g}
}

// A winter night at Fairbanks (dark) for sky-independent checks.
var darkNight = time.Date(2026, 1, 15, 9, 50, 0, 0, time.UTC)

const fbLat, fbLon = 65, -148

func TestVerdictLevels(t *testing.T) {
	cases := []struct {
		name  string
		cells map[[2]int]uint8
		want  Level
		where string
	}{
		{"strong overhead", map[[2]int]uint8{{fbLon, fbLat}: 70}, Likely, "overhead"},
		{"moderate overhead", map[[2]int]uint8{{fbLon, fbLat}: 25}, Possible, "overhead"},
		{"strong to the north", map[[2]int]uint8{{fbLon + 1, fbLat + 4}: 40}, Possible, "horizon"},
		{"weak to the north", map[[2]int]uint8{{fbLon, fbLat + 3}: 12}, Low, "horizon"},
		{"beyond horizon reach", map[[2]int]uint8{{fbLon, fbLat + 6}: 90}, Unlikely, "none"},
		// Equatorward activity is NOT visible on your poleward horizon.
		{"activity to the south only", map[[2]int]uint8{{fbLon, fbLat - 2}: 90}, Unlikely, "none"},
		{"nothing", nil, Unlikely, "none"},
	}
	for _, c := range cases {
		v := Evaluate(gridWith(c.cells), fbLat, fbLon, darkNight)
		if v.Sky != Dark {
			t.Fatalf("test assumes darkness, got %s (%.1f°)", v.Sky, v.SunElevation)
		}
		if v.Level != c.want || v.Where != c.where {
			t.Errorf("%s: got %s/%s, want %s/%s (%s)", c.name, v.Level, v.Where, c.want, c.where, v.Headline)
		}
		if v.Basis != "modeled" {
			t.Errorf("verdict must always be labeled modeled")
		}
	}
}

func TestSouthernHemisphereLooksSouth(t *testing.T) {
	// Hobart, Tasmania (-43, 147). Activity 3° further south (poleward there).
	night := time.Date(2026, 6, 21, 13, 0, 0, 0, time.UTC) // ~23:00 local, midwinter
	v := Evaluate(gridWith(map[[2]int]uint8{{147, -46}: 35}), -43, 147, night)
	if v.Hemisphere != "south" || v.Level != Possible || !strings.Contains(v.Headline, "southern") {
		t.Errorf("got %+v", v)
	}
}

func TestDaylightNeverSaysGoLook(t *testing.T) {
	// Fairbanks at local noon in March: daylight, even with a huge storm overhead.
	noon := time.Date(2026, 3, 20, 22, 0, 0, 0, time.UTC)
	v := Evaluate(gridWith(map[[2]int]uint8{{fbLon, fbLat}: 95}), fbLat, fbLon, noon)
	if v.Sky != Bright || v.Level != NotNow || v.Activity != Likely {
		t.Errorf("got sky=%s level=%s activity=%s", v.Sky, v.Level, v.Activity)
	}
	if !strings.Contains(v.Headline, "Too bright") {
		t.Errorf("headline = %q", v.Headline)
	}
}

func TestLongitudeWrapAtDateline(t *testing.T) {
	// Location at lon 179; activity at lon -179 (== 181) is 2° away -> in reach.
	v := Evaluate(gridWith(map[[2]int]uint8{{-179, 66}: 40}), 64, 179, darkNight)
	if v.Horizon != 40 {
		t.Errorf("dateline wrap broken: horizon=%d", v.Horizon)
	}
}

func TestEvaluateRealFixture(t *testing.T) {
	b, err := os.ReadFile("../parse/testdata/ovation.json")
	if err != nil {
		t.Fatal(err)
	}
	r, err := parse.ParseOvation(b)
	if err != nil {
		t.Fatal(err)
	}
	o := r.Data.(parse.Ovation)
	// The fixture is a quiet period (max 17%) — no location should come out "likely".
	for _, loc := range [][2]int{{65, -148}, {69, 19}, {60, 25}, {23, 73}, {-43, 147}} {
		v := Evaluate(o, loc[0], loc[1], o.ForecastTime)
		if v.Activity == Likely {
			t.Errorf("%v: quiet fixture produced 'likely'", loc)
		}
	}
	// Ahmedabad: no aurora, ever, at this activity level.
	if v := Evaluate(o, 23, 73, o.ForecastTime); v.Activity != Unlikely {
		t.Errorf("Ahmedabad activity = %s", v.Activity)
	}
}
