package aurora

import (
	"math"
	"time"
)

// Moon is where the Moon is and how bright it is. Moonlight washes out faint
// aurora, so the outlook reports it next to the Kp forecast.
type Moon struct {
	Altitude     float64 `json:"altitude"`     // degrees above the horizon (topocentric, approx.)
	Azimuth      float64 `json:"azimuth"`      // degrees clockwise from true north
	Illumination float64 `json:"illumination"` // 0..1 fraction of the disc lit
	Waxing       bool    `json:"waxing"`
}

func sind(d float64) float64 { return math.Sin(rad(d)) }
func cosd(d float64) float64 { return math.Cos(rad(d)) }

// MoonAt uses the Astronomical Almanac's low-precision lunar formulas
// (~0.3° in longitude, ~0.2° in latitude) plus a parallax correction. Ample
// for "is the Moon up and bright", which is all we use it for.
func MoonAt(t time.Time, lat, lon float64) Moon {
	jd := float64(t.UTC().UnixNano())/86400e9 + 2440587.5
	n := jd - 2451545.0
	T := n / 36525
	lambda := 218.32 + 481267.881*T +
		6.29*sind(134.9+477198.85*T) - 1.27*sind(259.2-413335.38*T) +
		0.66*sind(235.7+890534.23*T) + 0.21*sind(269.9+954397.70*T) -
		0.19*sind(357.5+35999.05*T) - 0.11*sind(186.6+966404.05*T)
	beta := 5.13*sind(93.3+483202.03*T) + 0.28*sind(228.2+960400.87*T) -
		0.28*sind(318.3+6003.18*T) - 0.17*sind(217.6-407332.20*T)
	// Horizontal parallax → topocentric altitude correction.
	hp := 0.9508 + 0.0518*cosd(134.9+477198.85*T) + 0.0095*cosd(259.2-413335.38*T) +
		0.0078*cosd(235.7+890534.23*T) + 0.0028*cosd(269.9+954397.70*T)

	eps := 23.439 - 0.0000004*n
	// Ecliptic → equatorial.
	x := cosd(beta) * cosd(lambda)
	y := cosd(eps)*cosd(beta)*sind(lambda) - sind(eps)*sind(beta)
	z := sind(eps)*cosd(beta)*sind(lambda) + cosd(eps)*sind(beta)
	ra := math.Atan2(y, x)
	dec := math.Asin(z)

	gmstHours := mod(18.697374558+24.06570982441908*n, 24)
	ha := rad(gmstHours*15+lon) - ra
	phi := rad(lat)
	alt := deg(math.Asin(math.Sin(phi)*math.Sin(dec) + math.Cos(phi)*math.Cos(dec)*math.Cos(ha)))
	alt -= hp * math.Cos(rad(alt))

	// Illuminated fraction from the Sun–Moon elongation (Sun distance ≫ Moon's).
	sunLon := sunEclipticLongitude(n)
	cosPsi := cosd(beta) * cosd(lambda-sunLon)
	illum := (1 - cosPsi) / 2
	waxing := mod(lambda-sunLon, 360) < 180
	az := azimuth(ha, dec, phi)
	return Moon{Altitude: math.Round(alt*10) / 10, Azimuth: math.Round(az*10) / 10, Illumination: math.Round(illum*100) / 100, Waxing: waxing}
}

// sunEclipticLongitude: same low-precision Sun as SunElevation, in degrees.
func sunEclipticLongitude(n float64) float64 {
	L := mod(280.460+0.9856474*n, 360)
	g := rad(mod(357.528+0.9856003*n, 360))
	return L + 1.915*math.Sin(g) + 0.020*math.Sin(2*g)
}

// MoonPhaseName is the conventional name for an illuminated fraction.
func MoonPhaseName(m Moon) string {
	switch k := m.Illumination; {
	case k < 0.03:
		return "new moon"
	case k > 0.97:
		return "full moon"
	case k < 0.47:
		if m.Waxing {
			return "waxing crescent"
		}
		return "waning crescent"
	case k <= 0.53:
		if m.Waxing {
			return "first quarter"
		}
		return "last quarter"
	default:
		if m.Waxing {
			return "waxing gibbous"
		}
		return "waning gibbous"
	}
}
