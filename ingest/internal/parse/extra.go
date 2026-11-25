package parse

// Parsers for the second wave of feeds (DECISIONS D-013). Same rules as the
// rest of the package: pure, range-checked, real-fixture tested, and an
// unparseable or empty payload is an error (feed unhealthy), never a guess.

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ---------- Hemispheric power (OVATION) ----------

// HemiPowerPoint is NOAA's modeled total auroral power per hemisphere, GW.
type HemiPowerPoint struct {
	Observation time.Time `json:"observation"`
	Forecast    time.Time `json:"forecast"`
	North       float64   `json:"north"`
	South       float64   `json:"south"`
}

type HemiPower struct {
	Points []HemiPowerPoint `json:"points"`
}

const HPIMin, HPIMax = 0.0, 2000.0 // GW; the 2003 Halloween storms peaked ~250 GW

// ParseHemiPower parses text/aurora-nowcast-hemi-power.txt.
func ParseHemiPower(b []byte) (Result, error) {
	var pts []HemiPowerPoint
	rej := 0
	sc := bufio.NewScanner(bytes.NewReader(b))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		f := strings.Fields(line)
		if len(f) != 4 {
			rej++
			continue
		}
		obs, e1 := time.ParseInLocation("2006-01-02_15:04", f[0], time.UTC)
		fc, e2 := time.ParseInLocation("2006-01-02_15:04", f[1], time.UTC)
		n, e3 := strconv.ParseFloat(f[2], 64)
		s, e4 := strconv.ParseFloat(f[3], 64)
		if e1 != nil || e2 != nil || e3 != nil || e4 != nil || !inRange(n, HPIMin, HPIMax) || !inRange(s, HPIMin, HPIMax) {
			rej++
			continue
		}
		pts = append(pts, HemiPowerPoint{Observation: obs, Forecast: fc, North: n, South: s})
	}
	if len(pts) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].Observation.Before(pts[j].Observation) })
	return Result{Data: HemiPower{Points: pts}, DataTime: pts[len(pts)-1].Observation, Rejected: rej}, nil
}

// ---------- Kyoto Dst (hourly, quick-look) ----------

type DstPoint struct {
	Time time.Time `json:"time"`
	Dst  float64   `json:"dst"` // nT; storms push it negative (−50 moderate, −100 intense)
}

type DstSeries struct {
	Points []DstPoint `json:"points"`
}

const DstMin, DstMax = -2000.0, 300.0

// ParseKyotoDst parses products/kyoto-dst.json.
func ParseKyotoDst(b []byte) (Result, error) {
	var rows []struct {
		TimeTag string   `json:"time_tag"`
		Dst     *float64 `json:"dst"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("kyoto_dst: %w", err)
	}
	var pts []DstPoint
	rej := 0
	for _, r := range rows {
		t, err := ParseTime(r.TimeTag)
		if err != nil || r.Dst == nil || !inRange(*r.Dst, DstMin, DstMax) {
			rej++
			continue
		}
		pts = append(pts, DstPoint{Time: t, Dst: *r.Dst})
	}
	if len(pts) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].Time.Before(pts[j].Time) })
	return Result{Data: DstSeries{Points: pts}, DataTime: pts[len(pts)-1].Time, Rejected: rej}, nil
}

// ---------- GOES integral protons ----------

type ProtonPoint struct {
	Time time.Time `json:"time"`
	P10  *float64  `json:"p10"`  // ≥10 MeV, pfu — NOAA S-scale channel
	P100 *float64  `json:"p100"` // ≥100 MeV, pfu
}

type ProtonSeries struct {
	Satellite int           `json:"satellite"`
	Points    []ProtonPoint `json:"points"`
}

const ProtonMin, ProtonMax = 1e-4, 1e7 // pfu

// ParseProtons parses json/goes/primary/integral-protons-1-day.json, keeping
// the ≥10 MeV (S-scale) and ≥100 MeV channels.
func ParseProtons(b []byte) (Result, error) {
	var rows []struct {
		TimeTag   string   `json:"time_tag"`
		Satellite int      `json:"satellite"`
		Flux      *float64 `json:"flux"`
		Energy    string   `json:"energy"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("protons: %w", err)
	}
	byT := map[time.Time]*ProtonPoint{}
	sat, rej := 0, 0
	for _, r := range rows {
		if r.Energy != ">=10 MeV" && r.Energy != ">=100 MeV" {
			continue
		}
		t, err := ParseTime(r.TimeTag)
		if err != nil || r.Flux == nil || !inRange(*r.Flux, ProtonMin, ProtonMax) {
			rej++
			continue
		}
		p := byT[t]
		if p == nil {
			p = &ProtonPoint{Time: t}
			byT[t] = p
		}
		v := *r.Flux
		if r.Energy == ">=10 MeV" {
			p.P10 = &v
		} else {
			p.P100 = &v
		}
		sat = r.Satellite
	}
	if len(byT) == 0 {
		return Result{}, ErrNoValidData
	}
	out := ProtonSeries{Satellite: sat}
	for _, p := range byT {
		out.Points = append(out.Points, *p)
	}
	sort.Slice(out.Points, func(i, j int) bool { return out.Points[i].Time.Before(out.Points[j].Time) })
	return Result{Data: out, DataTime: out.Points[len(out.Points)-1].Time, Rejected: rej}, nil
}

// SScale is NOAA's solar radiation storm level for a ≥10 MeV flux (pfu).
func SScale(p10 float64) int {
	switch {
	case p10 >= 1e5:
		return 5
	case p10 >= 1e4:
		return 4
	case p10 >= 1e3:
		return 3
	case p10 >= 1e2:
		return 2
	case p10 >= 10:
		return 1
	}
	return 0
}

// ---------- Solar active regions ----------

type Region struct {
	Number    int    `json:"number"`
	Location  string `json:"location"`  // e.g. N15W75
	Latitude  int    `json:"latitude"`  // heliographic, + north
	Longitude int    `json:"longitude"` // from central meridian, + west
	Area      int    `json:"area"`      // millionths of a hemisphere
	SpotClass string `json:"spotClass"` // McIntosh
	MagClass  string `json:"magClass"`  // Mount Wilson (A, B, BG, BGD…)
	Spots     int    `json:"spots"`
	CProb     int    `json:"cFlareProbability"`
	MProb     int    `json:"mFlareProbability"`
	XProb     int    `json:"xFlareProbability"`
	CFlares   int    `json:"cFlares"`
	MFlares   int    `json:"mFlares"`
	XFlares   int    `json:"xFlares"`
}

type Regions struct {
	Observed string   `json:"observed"` // YYYY-MM-DD of the region report
	Items    []Region `json:"items"`
}

var locRe = regexp.MustCompile(`^([NS])(\d{1,2})([EW])(\d{1,3})$`)

// ParseSolarRegions parses json/solar_regions.json and keeps the newest day.
func ParseSolarRegions(b []byte) (Result, error) {
	var rows []struct {
		Date     string `json:"observed_date"`
		Region   *int   `json:"region"`
		Location string `json:"location"`
		Area     *int   `json:"area"`
		Spot     string `json:"spot_class"`
		Mag      string `json:"mag_class"`
		Spots    *int   `json:"number_spots"`
		C        *int   `json:"c_flare_probability"`
		M        *int   `json:"m_flare_probability"`
		X        *int   `json:"x_flare_probability"`
		CE       *int   `json:"c_xray_events"`
		ME       *int   `json:"m_xray_events"`
		XE       *int   `json:"x_xray_events"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("regions: %w", err)
	}
	latest := ""
	for _, r := range rows {
		if r.Date > latest {
			latest = r.Date
		}
	}
	day, err := time.ParseInLocation("2006-01-02", latest, time.UTC)
	if err != nil {
		return Result{}, ErrNoValidData
	}
	iv := func(p *int) int {
		if p == nil {
			return 0
		}
		return *p
	}
	out := Regions{Observed: latest, Items: []Region{}}
	rej := 0
	for _, r := range rows {
		if r.Date != latest || r.Region == nil {
			continue
		}
		m := locRe.FindStringSubmatch(r.Location)
		if m == nil {
			rej++
			continue
		}
		lat, _ := strconv.Atoi(m[2])
		lon, _ := strconv.Atoi(m[4])
		if m[1] == "S" {
			lat = -lat
		}
		if m[3] == "E" {
			lon = -lon
		}
		probOK := func(p *int) bool { return p == nil || (*p >= 0 && *p <= 100) }
		if lat > 60 || lat < -60 || lon > 120 || lon < -120 || !probOK(r.C) || !probOK(r.M) || !probOK(r.X) || iv(r.Area) < 0 || iv(r.Area) > 10000 {
			rej++
			continue
		}
		out.Items = append(out.Items, Region{
			Number: *r.Region, Location: r.Location, Latitude: lat, Longitude: lon, Area: iv(r.Area),
			SpotClass: r.Spot, MagClass: r.Mag, Spots: iv(r.Spots),
			CProb: iv(r.C), MProb: iv(r.M), XProb: iv(r.X), CFlares: iv(r.CE), MFlares: iv(r.ME), XFlares: iv(r.XE),
		})
	}
	sort.Slice(out.Items, func(i, j int) bool { return out.Items[i].Number < out.Items[j].Number })
	// The report covers the UTC day; "data time" = start of that day + 24 h
	// would overstate freshness, so we use the day itself.
	return Result{Data: out, DataTime: day, Rejected: rej}, nil
}

// ---------- 7-day flare list ----------

type FlareEvent struct {
	Begin    time.Time  `json:"begin"`
	Peak     time.Time  `json:"peak"`
	End      *time.Time `json:"end,omitempty"`
	MaxClass string     `json:"maxClass"`
	MaxFlux  float64    `json:"maxFlux"`
}

type FlareList struct {
	Items []FlareEvent `json:"items"` // newest first
}

var classRe = regexp.MustCompile(`^[ABCMX]\d+(\.\d+)?$`)

// ParseFlares7Day parses json/goes/primary/xray-flares-7-day.json.
func ParseFlares7Day(b []byte) (Result, error) {
	var rows []struct {
		Begin   string   `json:"begin_time"`
		Max     string   `json:"max_time"`
		End     *string  `json:"end_time"`
		Class   string   `json:"max_class"`
		MaxFlux *float64 `json:"max_xrlong"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("flares7: %w", err)
	}
	out := FlareList{Items: []FlareEvent{}}
	rej := 0
	for _, r := range rows {
		bt, e1 := ParseTime(r.Begin)
		mt, e2 := ParseTime(r.Max)
		if e1 != nil || e2 != nil || !classRe.MatchString(r.Class) || r.MaxFlux == nil || !inRange(*r.MaxFlux, FluxMin, FluxMax) {
			rej++
			continue
		}
		ev := FlareEvent{Begin: bt, Peak: mt, MaxClass: r.Class, MaxFlux: *r.MaxFlux}
		if r.End != nil {
			if et, err := ParseTime(*r.End); err == nil {
				ev.End = &et
			}
		}
		out.Items = append(out.Items, ev)
	}
	sort.Slice(out.Items, func(i, j int) bool { return out.Items[i].Begin.After(out.Items[j].Begin) })
	// An empty week of flares is a valid answer, not a failure.
	return Result{Data: out, Rejected: rej}, nil
}

// ---------- F10.7 radio flux ----------

type F107 struct {
	Time time.Time `json:"time"`
	Flux float64   `json:"flux"` // solar flux units
}

type F107Series struct {
	Points []F107 `json:"points"`
}

// ParseF107 parses json/f107_cm_flux.json (newest first upstream).
func ParseF107(b []byte) (Result, error) {
	var rows []struct {
		TimeTag string   `json:"time_tag"`
		Freq    int      `json:"frequency"`
		Flux    *float64 `json:"flux"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("f107: %w", err)
	}
	seen := map[time.Time]bool{}
	var pts []F107
	rej := 0
	for _, r := range rows {
		t, err := ParseTime(r.TimeTag)
		if err != nil || r.Freq != 2800 || r.Flux == nil || !inRange(*r.Flux, 30, 1000) {
			rej++
			continue
		}
		if seen[t] {
			continue
		}
		seen[t] = true
		pts = append(pts, F107{Time: t, Flux: *r.Flux})
	}
	if len(pts) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].Time.Before(pts[j].Time) })
	return Result{Data: F107Series{Points: pts}, DataTime: pts[len(pts)-1].Time, Rejected: rej}, nil
}

// ---------- 27-day outlook ----------

type OutlookDay struct {
	Date  string  `json:"date"` // YYYY-MM-DD
	F107  float64 `json:"f107"`
	Ap    float64 `json:"ap"`
	MaxKp float64 `json:"maxKp"`
}

type Outlook27 struct {
	Issued time.Time    `json:"issued"`
	Days   []OutlookDay `json:"days"`
}

var issuedRe = regexp.MustCompile(`(?m)^:Issued:\s+(\d{4} \w{3} \d{2} \d{4}) UTC`)

func parseIssued(b []byte) (time.Time, error) {
	m := issuedRe.FindSubmatch(b)
	if m == nil {
		return time.Time{}, fmt.Errorf("no :Issued: line")
	}
	return time.ParseInLocation("2006 Jan 02 1504", string(m[1]), time.UTC)
}

// Parse27DayOutlook parses text/27-day-outlook.txt.
func Parse27DayOutlook(b []byte) (Result, error) {
	issued, err := parseIssued(b)
	if err != nil {
		return Result{}, fmt.Errorf("27day: %w", err)
	}
	out := Outlook27{Issued: issued}
	rej := 0
	sc := bufio.NewScanner(bytes.NewReader(b))
	for sc.Scan() {
		f := strings.Fields(sc.Text())
		if len(f) != 6 || strings.HasPrefix(f[0], "#") || strings.HasPrefix(f[0], ":") {
			continue
		}
		d, err := time.ParseInLocation("2006 Jan 02", f[0]+" "+f[1]+" "+f[2], time.UTC)
		if err != nil {
			continue
		}
		fx, e1 := strconv.ParseFloat(f[3], 64)
		ap, e2 := strconv.ParseFloat(f[4], 64)
		kp, e3 := strconv.ParseFloat(f[5], 64)
		if e1 != nil || e2 != nil || e3 != nil || !inRange(fx, 30, 1000) || !inRange(ap, 0, 400) || !inRange(kp, KpMin, KpMax) {
			rej++
			continue
		}
		out.Days = append(out.Days, OutlookDay{Date: d.Format("2006-01-02"), F107: fx, Ap: ap, MaxKp: kp})
	}
	if len(out.Days) == 0 {
		return Result{}, ErrNoValidData
	}
	return Result{Data: out, DataTime: issued, Rejected: rej}, nil
}

// ---------- Forecast discussion ----------

type DiscussionSection struct {
	Title    string `json:"title"`
	Summary  string `json:"summary"`
	Forecast string `json:"forecast"`
}

type Discussion struct {
	Issued   time.Time           `json:"issued"`
	Sections []DiscussionSection `json:"sections"`
}

// ParseDiscussion parses text/discussion.txt: NOAA forecasters' own words.
// Hard-wrapped lines are re-joined into paragraphs; text is otherwise verbatim.
func ParseDiscussion(b []byte) (Result, error) {
	issued, err := parseIssued(b)
	if err != nil {
		return Result{}, fmt.Errorf("discussion: %w", err)
	}
	out := Discussion{Issued: issued}
	var cur *DiscussionSection
	var field *string
	sc := bufio.NewScanner(bytes.NewReader(b))
	for sc.Scan() {
		line := strings.TrimRight(sc.Text(), " \r")
		switch {
		case strings.HasPrefix(line, ":") || strings.HasPrefix(line, "#"):
			continue
		case line == "":
			continue
		case strings.HasPrefix(line, ".24 hr Summary"):
			if cur != nil {
				field = &cur.Summary
			}
		case strings.HasPrefix(line, ".Forecast"):
			if cur != nil {
				field = &cur.Forecast
			}
		case isHeading(line):
			out.Sections = append(out.Sections, DiscussionSection{Title: strings.TrimSpace(line)})
			cur = &out.Sections[len(out.Sections)-1]
			field = nil
		case field != nil:
			if *field != "" {
				*field += " "
			}
			*field += strings.TrimSpace(line)
		}
	}
	if len(out.Sections) == 0 {
		return Result{}, ErrNoValidData
	}
	return Result{Data: out, DataTime: issued}, nil
}

func isHeading(line string) bool {
	switch strings.TrimSpace(line) {
	case "Solar Activity", "Energetic Particle", "Solar Wind", "Geospace":
		return true
	}
	return false
}

// ---------- NASA DONKI CMEs ----------

type CMEImpact struct {
	Location string    `json:"location"`
	Arrival  time.Time `json:"arrival"`
	Glancing bool      `json:"glancing"`
}

type CME struct {
	ID            string      `json:"id"`
	Start         time.Time   `json:"start"`
	Speed         *float64    `json:"speed"`     // km/s, most accurate analysis
	HalfAngle     *float64    `json:"halfAngle"` // degrees
	Latitude      *float64    `json:"latitude"`  // direction, heliographic
	Longitude     *float64    `json:"longitude"` // 0 = toward Earth
	Type          string      `json:"type,omitempty"`
	Note          string      `json:"note"`
	Source        string      `json:"source,omitempty"`
	Link          string      `json:"link"`
	EarthArrival  *time.Time  `json:"earthArrival,omitempty"` // WSA-Enlil modeled shock arrival
	EarthGlancing bool        `json:"earthGlancing"`
	KpRange       []float64   `json:"kpRange,omitempty"` // Enlil kp_90..kp_180 estimates
	Impacts       []CMEImpact `json:"impacts"`           // other spacecraft/planets
}

type CMEList struct {
	Items []CME `json:"items"` // newest first
}

// ParseDonkiCME parses api.nasa.gov/DONKI/CME. Only fields DONKI provides are
// filled; arrival times are WSA-Enlil MODEL output and labeled as such.
func ParseDonkiCME(b []byte) (Result, error) {
	type enlil struct {
		Completed string   `json:"modelCompletionTime"`
		Arrival   *string  `json:"estimatedShockArrivalTime"`
		EarthGB   bool     `json:"isEarthGB"`
		Kp90      *float64 `json:"kp_90"`
		Kp135     *float64 `json:"kp_135"`
		Kp180     *float64 `json:"kp_180"`
		Impacts   []struct {
			Location string `json:"location"`
			Arrival  string `json:"arrivalTime"`
			Glancing bool   `json:"isGlancingBlow"`
		} `json:"impactList"`
	}
	var rows []struct {
		ID       string `json:"activityID"`
		Start    string `json:"startTime"`
		Source   string `json:"sourceLocation"`
		Note     string `json:"note"`
		Link     string `json:"link"`
		Analyses []struct {
			Most      bool     `json:"isMostAccurate"`
			Speed     *float64 `json:"speed"`
			HalfAngle *float64 `json:"halfAngle"`
			Lat       *float64 `json:"latitude"`
			Lon       *float64 `json:"longitude"`
			Type      string   `json:"type"`
			Enlil     []enlil  `json:"enlilList"`
		} `json:"cmeAnalyses"`
	}
	// DONKI returns an empty body (not "[]") when there are no events.
	if len(bytes.TrimSpace(b)) == 0 {
		return Result{Data: CMEList{Items: []CME{}}}, nil
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("donki: %w", err)
	}
	out := CMEList{Items: []CME{}}
	rej := 0
	for _, r := range rows {
		st, err := donkiTime(r.Start)
		if err != nil {
			rej++
			continue
		}
		c := CME{ID: r.ID, Start: st, Note: r.Note, Link: r.Link, Source: r.Source, Impacts: []CMEImpact{}}
		for _, a := range r.Analyses {
			if !a.Most {
				continue
			}
			if a.Speed != nil && inRange(*a.Speed, 50, 5000) {
				c.Speed = a.Speed
			}
			if a.HalfAngle != nil && inRange(*a.HalfAngle, 0, 180) {
				c.HalfAngle = a.HalfAngle
			}
			if a.Lat != nil && inRange(*a.Lat, -90, 90) {
				c.Latitude = a.Lat
			}
			if a.Lon != nil && inRange(*a.Lon, -180, 180) {
				c.Longitude = a.Lon
			}
			c.Type = a.Type
			// DONKI lists every WSA-Enlil run; only the newest run counts
			// (older runs are superseded, and mixing them duplicates impacts).
			var e *enlil
			for i := range a.Enlil {
				if e == nil || a.Enlil[i].Completed > e.Completed {
					e = &a.Enlil[i]
				}
			}
			if e == nil {
				continue
			}
			if e.Arrival != nil {
				if t, err := donkiTime(*e.Arrival); err == nil {
					c.EarthArrival, c.EarthGlancing = &t, e.EarthGB
				}
			}
			for _, k := range []*float64{e.Kp90, e.Kp135, e.Kp180} {
				if k != nil && inRange(*k, KpMin, KpMax) {
					c.KpRange = append(c.KpRange, *k)
				}
			}
			for _, im := range e.Impacts {
				if t, err := donkiTime(im.Arrival); err == nil {
					c.Impacts = append(c.Impacts, CMEImpact{Location: im.Location, Arrival: t, Glancing: im.Glancing})
				}
			}
		}
		out.Items = append(out.Items, c)
	}
	sort.Slice(out.Items, func(i, j int) bool { return out.Items[i].Start.After(out.Items[j].Start) })
	// Event-based: freshness is judged by poll success (zero DataTime), since
	// a quiet week legitimately has no new CMEs.
	return Result{Data: out, Rejected: rej}, nil
}

// donkiTime parses DONKI's "2026-11-25T13:26Z" (no seconds).
func donkiTime(s string) (time.Time, error) {
	if t, err := time.ParseInLocation("2006-01-02T15:04Z", s, time.UTC); err == nil {
		return t, nil
	}
	return ParseTime(s)
}

// ---------- WSA-Enlil animation frame list ----------

type EnlilFrames struct {
	Frames []EnlilFrame `json:"frames"`
}

type EnlilFrame struct {
	Time time.Time `json:"time"`
	Name string    `json:"name"` // file name under /images/animations/enlil/
}

var enlilRe = regexp.MustCompile(`^/images/animations/enlil/(enlil_com2_\d+_(\d{8}T\d{6})\.jpg)$`)

// ParseEnlilFrames parses products/animations/enlil.json.
func ParseEnlilFrames(b []byte) (Result, error) {
	var rows []struct {
		URL string `json:"url"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("enlil: %w", err)
	}
	var out EnlilFrames
	rej := 0
	for _, r := range rows {
		m := enlilRe.FindStringSubmatch(r.URL)
		if m == nil {
			rej++
			continue
		}
		t, err := time.ParseInLocation("20060102T150405", m[2], time.UTC)
		if err != nil {
			rej++
			continue
		}
		out.Frames = append(out.Frames, EnlilFrame{Time: t, Name: m[1]})
	}
	if len(out.Frames) == 0 {
		return Result{}, ErrNoValidData
	}
	sort.Slice(out.Frames, func(i, j int) bool { return out.Frames[i].Time.Before(out.Frames[j].Time) })
	// The model run time is the first frame's day; the run covers past + future.
	return Result{Data: out, DataTime: out.Frames[0].Time, Rejected: rej}, nil
}

// ---------- SDO 48-hour movies ----------

// SunMovie is a cached SDO MP4. Served by our API with Range support.
type SunMovie struct {
	Band  string    `json:"band"`
	Time  time.Time `json:"time"` // upstream Last-Modified (newest frame ≈ this)
	Bytes []byte    `json:"-"`
	Size  int       `json:"size"`
}

// ParseSunMovie validates an MP4 (ISO BMFF "ftyp" box) and timestamps it.
func ParseSunMovie(band string) func([]byte, http.Header) (Result, error) {
	return func(body []byte, h http.Header) (Result, error) {
		if len(body) < 100_000 || !bytes.Equal(body[4:8], []byte("ftyp")) {
			return Result{}, fmt.Errorf("sun movie %s: not a plausible MP4 (%d bytes)", band, len(body))
		}
		t, err := http.ParseTime(h.Get("Last-Modified"))
		if err != nil {
			return Result{}, fmt.Errorf("sun movie %s: missing/invalid Last-Modified: %w", band, err)
		}
		m := SunMovie{Band: band, Time: t.UTC(), Bytes: body, Size: len(body)}
		return Result{Data: m, DataTime: m.Time}, nil
	}
}

// ---------- 3-day geomagnetic activity probabilities ----------

type StormProbDay struct {
	Date     string `json:"date"` // YYYY-MM-DD (UTC day)
	Active   int    `json:"active"`
	Minor    int    `json:"minor"`    // G1
	Moderate int    `json:"moderate"` // G2
	Strong   int    `json:"strong"`   // G3–G5
}

type StormProbs struct {
	Issued time.Time      `json:"issued"`
	Days   []StormProbDay `json:"days"`
}

var (
	probRangeRe = regexp.MustCompile(`(?m)^NOAA Geomagnetic Activity Probabilities (\d{1,2}) ([A-Z][a-z]{2})-(\d{1,2}) ([A-Z][a-z]{2})`)
	probRowRe   = regexp.MustCompile(`(?m)^(Active|Minor storm|Moderate storm|Strong-Extreme storm)\s+(\d{1,3})/(\d{1,3})/(\d{1,3})\s*$`)
)

// ParseGeomag3Day parses text/3-day-geomag-forecast.txt: NOAA's own
// probabilities of active and storm conditions for the next three UTC days.
func ParseGeomag3Day(b []byte) (Result, error) {
	issued, err := parseIssued(b)
	if err != nil {
		return Result{}, fmt.Errorf("geomag3: %w", err)
	}
	m := probRangeRe.FindSubmatch(b)
	if m == nil {
		return Result{}, ErrNoValidData
	}
	// First day: same year as issue, unless the forecast crosses New Year.
	first, err := time.ParseInLocation("2 Jan 2006", fmt.Sprintf("%s %s %d", m[1], m[2], issued.Year()), time.UTC)
	if err != nil {
		return Result{}, fmt.Errorf("geomag3 date: %w", err)
	}
	if first.Before(issued.AddDate(0, 0, -2)) {
		first = first.AddDate(1, 0, 0)
	}
	out := StormProbs{Issued: issued}
	for i := 0; i < 3; i++ {
		out.Days = append(out.Days, StormProbDay{Date: first.AddDate(0, 0, i).Format("2006-01-02")})
	}
	found := 0
	for _, r := range probRowRe.FindAllSubmatch(b, -1) {
		var v [3]int
		for i := 0; i < 3; i++ {
			n, _ := strconv.Atoi(string(r[2+i]))
			if n < 0 || n > 100 {
				return Result{}, fmt.Errorf("geomag3: probability %d out of range", n)
			}
			v[i] = n
		}
		for i := 0; i < 3; i++ {
			switch string(r[1]) {
			case "Active":
				out.Days[i].Active = v[i]
			case "Minor storm":
				out.Days[i].Minor = v[i]
			case "Moderate storm":
				out.Days[i].Moderate = v[i]
			case "Strong-Extreme storm":
				out.Days[i].Strong = v[i]
			}
		}
		found++
	}
	if found != 4 {
		return Result{}, ErrNoValidData
	}
	return Result{Data: out, DataTime: issued}, nil
}
