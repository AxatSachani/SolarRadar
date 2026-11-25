package parse

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestHemiPower(t *testing.T) {
	r, err := ParseHemiPower(fixture(t, "hemi_power.txt"))
	if err != nil {
		t.Fatal(err)
	}
	pts := r.Data.(HemiPower).Points
	last := pts[len(pts)-1]
	// Last line: 2026-11-25_19:00  2026-11-25_20:06  12  12
	if last.North != 12 || last.South != 12 || !last.Observation.Equal(time.Date(2026, 11, 25, 19, 0, 0, 0, time.UTC)) ||
		!last.Forecast.Equal(time.Date(2026, 11, 25, 20, 6, 0, 0, time.UTC)) || !r.DataTime.Equal(last.Observation) {
		t.Errorf("last = %+v", last)
	}
	if pts[0].North != 15 || len(pts) < 200 {
		t.Errorf("first = %+v, n = %d", pts[0], len(pts))
	}
	if _, err := ParseHemiPower([]byte("# only comments\n")); err == nil {
		t.Errorf("empty file must fail")
	}
}

func TestKyotoDst(t *testing.T) {
	r, err := ParseKyotoDst(fixture(t, "kyoto_dst.json"))
	if err != nil {
		t.Fatal(err)
	}
	pts := r.Data.(DstSeries).Points
	if l := pts[len(pts)-1]; l.Dst != -2 || !l.Time.Equal(time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)) {
		t.Errorf("last = %+v", l)
	}
}

func TestProtons(t *testing.T) {
	r, err := ParseProtons(fixture(t, "protons_1day.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := r.Data.(ProtonSeries)
	if s.Satellite != 18 || len(s.Points) < 200 {
		t.Fatalf("series: sat %d n %d", s.Satellite, len(s.Points))
	}
	first := s.Points[0]
	if first.P10 == nil || *first.P10 != 0.23647496104240417 || first.P100 == nil {
		t.Errorf("first = %+v", first)
	}
	if SScale(*first.P10) != 0 || SScale(10) != 1 || SScale(1500) != 3 || SScale(2e5) != 5 {
		t.Errorf("S-scale thresholds")
	}
}

func TestSolarRegions(t *testing.T) {
	r, err := ParseSolarRegions(fixture(t, "solar_regions.json"))
	if err != nil {
		t.Fatal(err)
	}
	rg := r.Data.(Regions)
	if rg.Observed != "2026-11-25" || len(rg.Items) != 3 {
		t.Fatalf("regions = %+v", rg)
	}
	a := rg.Items[0] // 4579 N15W75, area 60, Hsx, C 10%
	if a.Number != 4579 || a.Latitude != 15 || a.Longitude != 75 || a.Area != 60 || a.SpotClass != "Hsx" || a.CProb != 10 {
		t.Errorf("4579 = %+v", a)
	}
	b := rg.Items[2] // 4582 N18E36: east is negative
	if b.Number != 4582 || b.Longitude != -36 {
		t.Errorf("4582 = %+v", b)
	}
	if c := rg.Items[1]; c.Number != 4581 || c.Latitude != -7 {
		t.Errorf("4581 = %+v", c)
	}
}

func TestFlares7Day(t *testing.T) {
	r, err := ParseFlares7Day(fixture(t, "xray_flares_7day.json"))
	if err != nil {
		t.Fatal(err)
	}
	it := r.Data.(FlareList).Items
	if len(it) != 43 || it[0].MaxClass != "B5.0" || it[0].End == nil || !it[0].Begin.After(it[len(it)-1].Begin) {
		t.Errorf("flares = %d first %+v", len(it), it[0])
	}
}

func TestF107(t *testing.T) {
	r, err := ParseF107(fixture(t, "f107.json"))
	if err != nil {
		t.Fatal(err)
	}
	pts := r.Data.(F107Series).Points
	if l := pts[len(pts)-1]; l.Flux != 88 || !l.Time.Equal(time.Date(2026, 11, 25, 17, 0, 0, 0, time.UTC)) {
		t.Errorf("last = %+v", l)
	}
	for i := 1; i < len(pts); i++ {
		if !pts[i].Time.After(pts[i-1].Time) {
			t.Fatalf("not strictly ordered at %d", i)
		}
	}
}

func Test27DayOutlook(t *testing.T) {
	r, err := Parse27DayOutlook(fixture(t, "outlook_27day.txt"))
	if err != nil {
		t.Fatal(err)
	}
	o := r.Data.(Outlook27)
	if !o.Issued.Equal(time.Date(2026, 11, 23, 1, 53, 0, 0, time.UTC)) || len(o.Days) != 27 {
		t.Fatalf("issued %v days %d", o.Issued, len(o.Days))
	}
	if d := o.Days[4]; d.Date != "2026-11-27" || d.F107 != 105 || d.Ap != 22 || d.MaxKp != 5 {
		t.Errorf("Nov 27 = %+v", d)
	}
}

func TestDiscussion(t *testing.T) {
	r, err := ParseDiscussion(fixture(t, "discussion.txt"))
	if err != nil {
		t.Fatal(err)
	}
	d := r.Data.(Discussion)
	if len(d.Sections) != 4 || d.Sections[0].Title != "Solar Activity" || d.Sections[3].Title != "Geospace" {
		t.Fatalf("sections = %+v", d.Sections)
	}
	g := d.Sections[3]
	if !strings.HasPrefix(g.Forecast, "Quiet to active conditions are expected") || !strings.Contains(g.Forecast, "G1 (Minor) geomagnetic storms are likely by late on 26 Nov") {
		t.Errorf("geospace forecast = %q", g.Forecast)
	}
	if strings.Contains(g.Summary, "\n") || g.Summary != "Geomagnetic field activity was at quiet to unsettled levels." {
		t.Errorf("summary = %q", g.Summary)
	}
}

func TestDonkiCME(t *testing.T) {
	r, err := ParseDonkiCME(fixture(t, "donki_cme.json"))
	if err != nil {
		t.Fatal(err)
	}
	it := r.Data.(CMEList).Items
	if len(it) != 27 || it[0].ID != "2026-11-25T13:26:00-CME-001" || it[0].Speed == nil || *it[0].Speed != 389 {
		t.Fatalf("first = %+v (n=%d)", it[0], len(it))
	}
	var nov18 *CME
	for i := range it {
		if it[i].ID == "2026-11-18T02:00:00-CME-001" {
			nov18 = &it[i]
		}
	}
	// Newest of two Enlil runs (5 impacts incl. Solar Orbiter); the older run is ignored.
	if nov18 == nil || nov18.EarthArrival != nil || len(nov18.Impacts) != 5 || nov18.Impacts[1].Location != "Mars" || !nov18.Impacts[1].Arrival.Equal(time.Date(2026, 11, 24, 2, 0, 0, 0, time.UTC)) || !nov18.Impacts[1].Glancing {
		t.Errorf("nov18 = %+v", nov18)
	}
	if r, err := ParseDonkiCME([]byte("")); err != nil || len(r.Data.(CMEList).Items) != 0 {
		t.Errorf("empty DONKI body is a valid quiet week")
	}
}

func TestEnlilFrames(t *testing.T) {
	r, err := ParseEnlilFrames(fixture(t, "enlil_frames.json"))
	if err != nil {
		t.Fatal(err)
	}
	f := r.Data.(EnlilFrames).Frames
	if len(f) != 169 || f[0].Name != "enlil_com2_58636_20261123T000000.jpg" || !f[0].Time.Equal(time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("frames %d first %+v", len(f), f[0])
	}
	if _, err := ParseEnlilFrames([]byte(`[{"url":"/../../etc/passwd"}]`)); err == nil {
		t.Errorf("unexpected paths must be rejected")
	}
}

func TestSunMovieValidation(t *testing.T) {
	p := ParseSunMovie("0193")
	h := http.Header{"Last-Modified": {"Wed, 25 Nov 2026 17:32:51 GMT"}}
	mp4 := append([]byte{0, 0, 0, 0x20, 'f', 't', 'y', 'p'}, make([]byte, 200_000)...)
	if r, err := p(mp4, h); err != nil || r.DataTime.Hour() != 17 {
		t.Errorf("valid movie rejected: %v", err)
	}
	if _, err := p(append([]byte("<html>"), make([]byte, 200_000)...), h); err == nil {
		t.Errorf("HTML accepted as movie")
	}
	if _, err := p(mp4, http.Header{}); err == nil {
		t.Errorf("movie without timestamp accepted")
	}
}

func TestGeomag3Day(t *testing.T) {
	r, err := ParseGeomag3Day(fixture(t, "geomag_3day.txt"))
	if err != nil {
		t.Fatal(err)
	}
	p := r.Data.(StormProbs)
	if !p.Issued.Equal(time.Date(2026, 11, 25, 22, 5, 0, 0, time.UTC)) || len(p.Days) != 3 {
		t.Fatalf("issued %v days %d", p.Issued, len(p.Days))
	}
	// Active 30/25/35, Minor 35/35/20, Moderate 15/20/05, Strong 01/05/01.
	d := p.Days[1]
	if d.Date != "2026-11-27" || d.Active != 25 || d.Minor != 35 || d.Moderate != 20 || d.Strong != 5 {
		t.Errorf("Nov 27 = %+v", d)
	}
	if p.Days[2].Date != "2026-11-28" || p.Days[2].Moderate != 5 {
		t.Errorf("Nov 28 = %+v", p.Days[2])
	}
	// New Year crossing: issued Dec 31, days start Jan 1 of the next year.
	ny := []byte(":Issued: 2026 Dec 31 2205 UTC\nNOAA Geomagnetic Activity Probabilities 01 Jan-03 Jan\nActive 10/10/10\nMinor storm 5/5/5\nModerate storm 1/1/1\nStrong-Extreme storm 1/1/1\n")
	if r, err := ParseGeomag3Day(ny); err != nil || r.Data.(StormProbs).Days[0].Date != "2027-01-01" {
		t.Errorf("new year: %v %+v", err, r.Data)
	}
	if _, err := ParseGeomag3Day([]byte(":Issued: 2026 Nov 25 2205 UTC\nno table\n")); err == nil {
		t.Errorf("missing table accepted")
	}
}
