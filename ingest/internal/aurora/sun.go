// Package aurora turns the OVATION grid into a plain-language verdict for one
// location. The verdict is a documented heuristic (DECISIONS D-005, SPEC.md),
// always labeled "modeled" to users.
package aurora

import (
	"math"
	"time"
)

func rad(d float64) float64 { return d * math.Pi / 180 }
func deg(r float64) float64 { return r * 180 / math.Pi }
func mod(a, b float64) float64 {
	m := math.Mod(a, b)
	if m < 0 {
		m += b
	}
	return m
}

// SunElevation returns the Sun's geometric elevation in degrees at time t for
// latitude/longitude in degrees (east positive). Low-precision solar position
// (Astronomical Almanac / NOAA short form): ~0.1° accurate, ample for deciding
// whether the sky is dark. Refraction is ignored (it only matters near 0°).
func SunElevation(t time.Time, lat, lon float64) float64 {
	e, _ := SunPosition(t, lat, lon)
	return e
}

// azimuth in degrees clockwise from true north for hour angle ha, declination
// dec and latitude phi (all radians).
func azimuth(ha, dec, phi float64) float64 {
	return mod(deg(math.Atan2(-math.Sin(ha), math.Tan(dec)*math.Cos(phi)-math.Sin(phi)*math.Cos(ha))), 360)
}

// SunPosition returns elevation and azimuth (degrees, azimuth from north).
func SunPosition(t time.Time, lat, lon float64) (float64, float64) {
	jd := float64(t.UTC().UnixNano())/86400e9 + 2440587.5
	n := jd - 2451545.0
	L := mod(280.460+0.9856474*n, 360)
	g := rad(mod(357.528+0.9856003*n, 360))
	lambda := rad(L + 1.915*math.Sin(g) + 0.020*math.Sin(2*g))
	eps := rad(23.439 - 0.0000004*n)
	ra := math.Atan2(math.Cos(eps)*math.Sin(lambda), math.Cos(lambda))
	dec := math.Asin(math.Sin(eps) * math.Sin(lambda))
	gmstHours := mod(18.697374558+24.06570982441908*n, 24)
	ha := rad(gmstHours*15+lon) - ra
	phi := rad(lat)
	return deg(math.Asin(math.Sin(phi)*math.Sin(dec) + math.Cos(phi)*math.Cos(dec)*math.Cos(ha))), azimuth(ha, dec, phi)
}
