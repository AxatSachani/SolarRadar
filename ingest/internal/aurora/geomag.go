package aurora

import "math"

// Geomagnetic (dipole) north pole, IGRF epoch 2025: ~80.8°N, 72.7°W. The pole
// drifts ~0.05°/yr; revisit when a new IGRF generation is published.
const (
	DipolePoleLat = 80.8
	DipolePoleLon = -72.7
)

// GeomagneticLatitude returns the dipole (centred, tilted) magnetic latitude
// of a geographic point, in degrees. Aurora organizes around this, which is
// why Edinburgh (56°N) sees more aurora than Moscow (56°N). The dipole is an
// approximation of the corrected geomagnetic coordinates used in research;
// differences of 1–3° are typical, hence "rule of thumb" in the UI.
func GeomagneticLatitude(lat, lon float64) float64 {
	s := math.Sin(rad(lat))*math.Sin(rad(DipolePoleLat)) +
		math.Cos(rad(lat))*math.Cos(rad(DipolePoleLat))*math.Cos(rad(lon-DipolePoleLon))
	return deg(math.Asin(math.Max(-1, math.Min(1, s))))
}

// Rule of thumb for the equatorward edge of the auroral oval as a function of
// Kp: |Λ| ≈ 66.5° − 2°·Kp (the linear relation behind NOAA's classic "Kp map",
// cf. Starkov 1994). It is where aurora can typically be seen low on the
// poleward horizon or by camera. Documented in DECISIONS D-012.
const (
	OvalEdgeAtKp0 = 66.5
	OvalEdgePerKp = 2.0
)

// OvalEdge returns the |geomagnetic latitude| of the oval's equatorward edge at Kp.
func OvalEdge(kp float64) float64 { return OvalEdgeAtKp0 - OvalEdgePerKp*kp }

// KpNeeded returns the Kp at which the oval edge reaches |Λ|, rounded to the
// nearest third, and false if even Kp 9 is not enough.
func KpNeeded(geomagLat float64) (float64, bool) {
	k := (OvalEdgeAtKp0 - math.Abs(geomagLat)) / OvalEdgePerKp
	if k <= 0 {
		return 0, true
	}
	if k > 9 {
		return 9, false
	}
	return math.Round(k*3) / 3, true
}
