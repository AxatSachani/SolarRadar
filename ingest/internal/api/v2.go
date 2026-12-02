package api

// Second-wave endpoints (SPEC.md "API v1 additions", DECISIONS D-012..D-014).
// Same contract as the rest: every block carries status/dataTime/ageSeconds,
// missing data is null, derived values name their formula in SPEC.md.

import (
	"bytes"
	"context"
	"errors"
	"math"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"solarradar/ingest/internal/aurora"
	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/history"
	"solarradar/ingest/internal/ondemand"
	"solarradar/ingest/internal/parse"
	"solarradar/ingest/internal/physics"
	"solarradar/ingest/internal/verify"
)

const cacheHour = "public, max-age=600, s-maxage=1800, stale-while-revalidate=3600"

func (s *Server) routesV2(mux *http.ServeMux, rl *rateLimiter) {
	mux.HandleFunc("GET /v1/space/hemipower", s.hemiPowerSeries)
	mux.HandleFunc("GET /v1/space/dst", s.dstSeries)
	mux.HandleFunc("GET /v1/storm/rank", s.stormRank)
	mux.HandleFunc("GET /v1/space/protons", s.protonSeries)
	mux.HandleFunc("GET /v1/space/outlook27", s.outlook27)
	mux.HandleFunc("GET /v1/space/discussion", s.discussion)
	mux.HandleFunc("GET /v1/space/stormprob", s.stormProb)
	mux.HandleFunc("GET /v1/space/cmes", s.cmes)
	mux.HandleFunc("GET /v1/space/enlil", s.enlilFrames)
	mux.Handle("GET /v1/space/enlil/{name}", rl.wrap(http.HandlerFunc(s.enlilFrame)))
	mux.HandleFunc("GET /v1/sun/regions", s.regions)
	mux.HandleFunc("GET /v1/sun/flares", s.flares7)
	mux.Handle("GET /v1/aurora/outlook", rl.wrap(http.HandlerFunc(s.auroraOutlook)))
	mux.Handle("GET /v1/places/search", rl.wrap(http.HandlerFunc(s.placeSearch)))
	mux.HandleFunc("GET /v1/aurora/history", s.auroraHistory)
	mux.HandleFunc("GET /v1/kp/verification", s.kpVerification)
	mux.Handle("GET /v1/aurora/month", rl.wrap(http.HandlerFunc(s.auroraMonth)))
	mux.Handle("GET /v1/sky/nearby", rl.wrap(http.HandlerFunc(s.skyNearby)))
}

// ---------- drivers (part of /v1/now) ----------

// drivers are physics derived from the newest MEASURED solar wind. Each
// value is null unless every input exists at the same minute.
type drivers struct {
	Time       *time.Time           `json:"time"` // minute of the inputs
	ClockAngle *float64             `json:"clockAngle"`
	Coupling   *float64             `json:"coupling"`       // Newell, ×1e3 units
	Pressure   *float64             `json:"pressure"`       // nPa
	ByGSM      *float64             `json:"byGsm"`          // nT
	ArrivalMin *float64             `json:"arrivalMinutes"` // ≈ L1→Earth at measured speed
	ArrivesAt  *time.Time           `json:"arrivesAt"`      // plasma time + delay
	Southward  physics.SouthwardRun `json:"southward"`
	BzMean30   *float64             `json:"bzMean30"`   // nT, last 30 min of data
	Coupling3h []couplingPoint      `json:"coupling3h"` // 10-min means for a sparkline
	Shock      *physics.Shock       `json:"shock"`      // possible interplanetary shock in the last 12 h (automatic detection)
}

type couplingPoint struct {
	Time     time.Time `json:"time"`
	Coupling float64   `json:"coupling"`
}

func round1(v float64) *float64 { r := math.Round(v*10) / 10; return &r }
func round2(v float64) *float64 { r := math.Round(v*100) / 100; return &r }

func (s *Server) buildDrivers() drivers {
	var d drivers
	d.Southward = physics.SouthwardRun{}
	wr, mr := s.Hub.State("wind").Get(), s.Hub.State("mag").Get()
	if wr == nil || mr == nil {
		return d
	}
	wind := wr.Data.(parse.WindSeries).Points
	mag := mr.Data.(parse.MagSeries).Points
	d.Southward = physics.Southward(mag)
	if sh := physics.LatestShock(wind, mag); sh != nil && s.Now().Sub(sh.Time) <= 12*time.Hour {
		d.Shock = sh
	}
	if len(mag) > 0 {
		newest := mag[len(mag)-1].Time
		if m, n := physics.Mean(mag, func(p parse.MagPoint) time.Time { return p.Time }, func(p parse.MagPoint) *float64 { return p.BzGSM }, newest, 30*time.Minute); n >= 10 {
			d.BzMean30 = round1(m)
		}
	}
	// Join by minute.
	type joined struct {
		t            time.Time
		v, n, by, bz *float64
	}
	byMin := map[int64]*joined{}
	for _, p := range wind {
		k := p.Time.Truncate(time.Minute).Unix()
		byMin[k] = &joined{t: p.Time.Truncate(time.Minute), v: p.Speed, n: p.Density}
	}
	var rows []*joined
	for _, p := range mag {
		k := p.Time.Truncate(time.Minute).Unix()
		if j, ok := byMin[k]; ok {
			j.by, j.bz = p.ByGSM, p.BzGSM
			rows = append(rows, j)
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].t.Before(rows[j].t) })
	// Newest minute with everything present.
	for i := len(rows) - 1; i >= 0; i-- {
		j := rows[i]
		if j.v == nil || j.by == nil || j.bz == nil {
			continue
		}
		t := j.t
		d.Time = &t
		d.ClockAngle = round1(physics.ClockAngle(*j.by, *j.bz))
		d.Coupling = round2(physics.NewellCoupling(*j.v, *j.by, *j.bz))
		d.ByGSM = j.by
		if j.n != nil {
			d.Pressure = round2(physics.DynamicPressure(*j.n, *j.v))
		}
		delay := physics.L1Delay(*j.v)
		d.ArrivalMin = round1(delay.Minutes())
		at := t.Add(delay)
		d.ArrivesAt = &at
		break
	}
	// 10-minute mean coupling over the last 3 h of joined data (gaps stay gaps).
	if len(rows) > 0 {
		end := rows[len(rows)-1].t
		buckets := map[int64][]float64{}
		for _, j := range rows {
			if j.t.Before(end.Add(-3*time.Hour)) || j.v == nil || j.by == nil || j.bz == nil {
				continue
			}
			k := j.t.Truncate(10 * time.Minute).Unix()
			buckets[k] = append(buckets[k], physics.NewellCoupling(*j.v, *j.by, *j.bz))
		}
		for k, vs := range buckets {
			if len(vs) < 3 {
				continue // too sparse to call a mean
			}
			sum := 0.0
			for _, v := range vs {
				sum += v
			}
			d.Coupling3h = append(d.Coupling3h, couplingPoint{Time: time.Unix(k, 0).UTC(), Coupling: *round2(sum / float64(len(vs)))})
		}
		sort.Slice(d.Coupling3h, func(a, b int) bool { return d.Coupling3h[a].Time.Before(d.Coupling3h[b].Time) })
	}
	return d
}

// ---------- extra "now" blocks ----------

type hemiNow struct {
	feedView
	North    *float64   `json:"north"`
	South    *float64   `json:"south"`
	Forecast *time.Time `json:"forecastTime"`
}

type dstNow struct {
	feedView
	Latest *parse.DstPoint `json:"latest"`
	Min24h *parse.DstPoint `json:"min24h"`
}

type protonNow struct {
	feedView
	P10    *float64   `json:"p10"`
	P100   *float64   `json:"p100"`
	SScale *int       `json:"sScale"`
	Time   *time.Time `json:"time"`
}

type f107Now struct {
	feedView
	Flux *float64   `json:"flux"`
	Time *time.Time `json:"time"`
}

type cmeNow struct {
	feedView
	Count7d       int         `json:"count7d"`
	EarthDirected []parse.CME `json:"earthDirected"` // with a modeled Earth arrival in the future or last 24 h
}

func (s *Server) fillSecondWave(out *nowResponse) {
	now := s.Now()
	out.Drivers = s.buildDrivers()

	var r *parse.Result
	out.HemiPower.feedView, r = s.view("hemi_power")
	if r != nil {
		pts := r.Data.(parse.HemiPower).Points
		l := pts[len(pts)-1]
		out.HemiPower.North, out.HemiPower.South, out.HemiPower.Forecast = ptr(l.North), ptr(l.South), ptr(l.Forecast)
	}
	out.Dst.feedView, r = s.view("dst")
	if r != nil {
		pts := r.Data.(parse.DstSeries).Points
		out.Dst.Latest = ptr(pts[len(pts)-1])
		for _, p := range pts {
			if now.Sub(p.Time) <= 24*time.Hour && (out.Dst.Min24h == nil || p.Dst < out.Dst.Min24h.Dst) {
				out.Dst.Min24h = ptr(p)
			}
		}
	}
	out.Protons.feedView, r = s.view("protons")
	if r != nil {
		pts := r.Data.(parse.ProtonSeries).Points
		for i := len(pts) - 1; i >= 0; i-- {
			if pts[i].P10 != nil {
				out.Protons.P10, out.Protons.P100, out.Protons.Time = pts[i].P10, pts[i].P100, ptr(pts[i].Time)
				out.Protons.SScale = ptr(parse.SScale(*pts[i].P10))
				break
			}
		}
	}
	out.F107.feedView, r = s.view("f107")
	if r != nil {
		pts := r.Data.(parse.F107Series).Points
		out.F107.Flux, out.F107.Time = ptr(pts[len(pts)-1].Flux), ptr(pts[len(pts)-1].Time)
	}
	out.CMEs.feedView, r = s.view("cme")
	out.CMEs.EarthDirected = []parse.CME{}
	if r != nil {
		items := r.Data.(parse.CMEList).Items
		out.CMEs.Count7d = len(items)
		for _, c := range items {
			if c.EarthArrival != nil && c.EarthArrival.After(now.Add(-24*time.Hour)) {
				out.CMEs.EarthDirected = append(out.CMEs.EarthDirected, c)
			}
		}
	}
}

// ---------- series endpoints ----------

func (s *Server) hemiPowerSeries(w http.ResponseWriter, r *http.Request) {
	hours := hoursParam(r, 24, 24)
	var out struct {
		feedView
		Points []parse.HemiPowerPoint `json:"points"`
	}
	var res *parse.Result
	out.feedView, res = s.view("hemi_power")
	out.Points = []parse.HemiPowerPoint{}
	if res != nil {
		since := s.Now().Add(-time.Duration(hours) * time.Hour)
		for _, p := range res.Data.(parse.HemiPower).Points {
			if !p.Observation.Before(since) {
				out.Points = append(out.Points, p)
			}
		}
	}
	writeJSON(w, 200, cacheSeries, out)
}

func (s *Server) dstSeries(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Points []parse.DstPoint `json:"points"`
	}
	var res *parse.Result
	out.feedView, res = s.view("dst")
	out.Points = []parse.DstPoint{}
	if res != nil {
		out.Points = res.Data.(parse.DstSeries).Points
	}
	writeJSON(w, 200, cacheSeries, out)
}

func (s *Server) protonSeries(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Satellite int                 `json:"satellite"`
		Points    []parse.ProtonPoint `json:"points"`
	}
	var res *parse.Result
	out.feedView, res = s.view("protons")
	out.Points = []parse.ProtonPoint{}
	if res != nil {
		ps := res.Data.(parse.ProtonSeries)
		out.Satellite, out.Points = ps.Satellite, ps.Points
	}
	writeJSON(w, 200, cacheSeries, out)
}

func (s *Server) outlook27(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Issued *time.Time         `json:"issued"`
		Days   []parse.OutlookDay `json:"days"`
	}
	var res *parse.Result
	out.feedView, res = s.view("outlook27")
	out.Days = []parse.OutlookDay{}
	if res != nil {
		o := res.Data.(parse.Outlook27)
		out.Issued, out.Days = ptr(o.Issued), o.Days
	}
	writeJSON(w, 200, cacheHour, out)
}

func (s *Server) discussion(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Issued   *time.Time                `json:"issued"`
		Sections []parse.DiscussionSection `json:"sections"`
	}
	var res *parse.Result
	out.feedView, res = s.view("discussion")
	out.Sections = []parse.DiscussionSection{}
	if res != nil {
		d := res.Data.(parse.Discussion)
		out.Issued, out.Sections = ptr(d.Issued), d.Sections
	}
	writeJSON(w, 200, cacheSlow, out)
}

func (s *Server) cmes(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Items []parse.CME `json:"items"`
	}
	var res *parse.Result
	out.feedView, res = s.view("cme")
	out.Items = []parse.CME{}
	if res != nil {
		out.Items = res.Data.(parse.CMEList).Items
	}
	writeJSON(w, 200, cacheSlow, out)
}

func (s *Server) regions(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Observed string         `json:"observed"`
		Items    []parse.Region `json:"items"`
	}
	var res *parse.Result
	out.feedView, res = s.view("regions")
	out.Items = []parse.Region{}
	if res != nil {
		rg := res.Data.(parse.Regions)
		out.Observed, out.Items = rg.Observed, rg.Items
	}
	writeJSON(w, 200, cacheSlow, out)
}

func (s *Server) flares7(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Items []parse.FlareEvent `json:"items"`
	}
	var res *parse.Result
	out.feedView, res = s.view("flares7")
	out.Items = []parse.FlareEvent{}
	if res != nil {
		out.Items = res.Data.(parse.FlareList).Items
	}
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- WSA-Enlil frames ----------

const enlilBase = "https://services.swpc.noaa.gov/images/animations/enlil/"

var enlilName = regexp.MustCompile(`^enlil_com2_\d+_\d{8}T\d{6}\.jpg$`)

func (s *Server) enlilFrames(w http.ResponseWriter, r *http.Request) {
	step := 3 // every 3rd hourly frame keeps the animation light (~56 frames)
	if v, err := strconv.Atoi(r.URL.Query().Get("step")); err == nil && v >= 1 && v <= 12 {
		step = v
	}
	type frame struct {
		Time time.Time `json:"time"`
		URL  string    `json:"url"`
	}
	var out struct {
		feedView
		Frames []frame `json:"frames"`
	}
	var res *parse.Result
	out.feedView, res = s.view("enlil")
	out.Frames = []frame{}
	if res != nil {
		fs := res.Data.(parse.EnlilFrames).Frames
		for i, f := range fs {
			if i%step == 0 || i == len(fs)-1 {
				out.Frames = append(out.Frames, frame{Time: f.Time, URL: "/v1/space/enlil/" + f.Name})
			}
		}
	}
	writeJSON(w, 200, cacheSlow, out)
}

func (s *Server) enlilFrame(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	// Only names from the current frame list (allow-list, not just a pattern):
	// we never proxy arbitrary upstream paths.
	known := false
	if res := s.Hub.State("enlil").Get(); res != nil && enlilName.MatchString(name) {
		for _, f := range res.Data.(parse.EnlilFrames).Frames {
			if f.Name == name {
				known = true
				break
			}
		}
	}
	if !known || s.Images == nil {
		writeError(w, http.StatusNotFound, "unknown frame")
		return
	}
	b, err := s.Images.Image(r.Context(), enlilBase, name)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "frame temporarily unavailable")
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(b))
}

// ---------- outlook (Kp forecast × darkness × clouds) ----------

type outlookResp struct {
	feedView // Kp forecast feed
	aurora.Outlook
	Clouds       *cloudBlock `json:"clouds"`
	CloudsStatus string      `json:"cloudsStatus"` // ok | unavailable
	Timezone     string      `json:"timezone,omitempty"`
}

type cloudBlock struct {
	FetchedAt time.Time            `json:"fetchedAt"`
	Model     string               `json:"model"`
	Hours     []ondemand.CloudHour `json:"hours"`
	// Per night: mean total cloud over its dark hours (only hours we have).
	Nights map[string]*int `json:"nights"`
	// Per bin start (RFC3339): mean total cloud over the bin's hours.
	Bins map[string]*int `json:"bins"`
}

func (s *Server) auroraOutlook(w http.ResponseWriter, r *http.Request) {
	lat, lon, ok := latLon(w, r)
	if !ok {
		return
	}
	var out outlookResp
	var res *parse.Result
	out.feedView, res = s.view("kp_forecast")
	if res == nil {
		out.Outlook = aurora.Outlook{Lat: lat, Lon: lon, Nights: []aurora.Night{}}
		out.CloudsStatus = "unavailable"
		writeJSON(w, 200, cacheSeries, out)
		return
	}
	now := s.Now()
	out.Outlook = aurora.BuildOutlook(res.Data.(parse.KpSeries).Points, lat, lon, now)
	out.CloudsStatus = "unavailable"
	if s.Weather != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		if c, err := s.Weather.Clouds(ctx, lat, lon); err == nil {
			out.Clouds = summarizeClouds(c, out.Outlook)
			out.CloudsStatus = "ok"
			out.Timezone = c.Timezone
		} else if !errors.Is(err, context.Canceled) {
			s.Log.Debug("clouds unavailable", "err", err)
		}
	}
	writeJSON(w, 200, cacheSeries, out)
}

func summarizeClouds(c ondemand.Clouds, o aurora.Outlook) *cloudBlock {
	cb := &cloudBlock{FetchedAt: c.FetchedAt, Model: c.Model, Hours: c.Hours, Nights: map[string]*int{}, Bins: map[string]*int{}}
	mean := func(from, to time.Time) *int {
		sum, n := 0, 0
		for _, h := range c.Hours {
			if !h.Time.Before(from) && h.Time.Before(to) {
				sum += h.Total
				n++
			}
		}
		if n == 0 {
			return nil // no forecast hours in range: unknown, not "clear"
		}
		v := int(math.Round(float64(sum) / float64(n)))
		return &v
	}
	for _, n := range o.Nights {
		if n.DarkStart != nil {
			cb.Nights[n.Date] = mean(n.DarkStart.Truncate(time.Hour), *n.DarkEnd)
		}
		for _, b := range n.Bins {
			cb.Bins[b.Start.Format(time.RFC3339)] = mean(b.Start, b.End)
		}
	}
	return cb
}

func latLon(w http.ResponseWriter, r *http.Request) (int, int, bool) {
	q := r.URL.Query()
	lat, ok1 := parseCoord(q.Get("lat"), -90, 90)
	lon, ok2 := parseCoord(q.Get("lon"), -180, 360)
	if !ok1 || !ok2 {
		writeError(w, http.StatusBadRequest, "lat must be -90..90 and lon -180..360")
		return 0, 0, false
	}
	if lon > 180 {
		lon -= 360
	}
	if lon == -180 {
		lon = 180
	}
	return lat, lon, true
}

// ---------- place search ----------

func (s *Server) placeSearch(w http.ResponseWriter, r *http.Request) {
	q := ondemand.NormalizeQuery(r.URL.Query().Get("q"))
	if q == "" {
		writeError(w, http.StatusBadRequest, "q must be 2–60 letters")
		return
	}
	if s.Weather == nil {
		writeError(w, http.StatusServiceUnavailable, "search unavailable")
		return
	}
	ps, err := s.Weather.Search(r.Context(), q)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "search temporarily unavailable")
		return
	}
	writeJSON(w, 200, "public, max-age=3600, s-maxage=86400", struct {
		Query   string           `json:"query"`
		Results []ondemand.Place `json:"results"`
	}{q, ps})
}

// ---------- SDO movies ----------

func (s *Server) sunMovie(w http.ResponseWriter, r *http.Request, band string) {
	st := s.Hub.State("sunmovie_" + band)
	if st == nil {
		writeError(w, http.StatusNotFound, "unknown band")
		return
	}
	res := st.Get()
	if res == nil {
		writeError(w, http.StatusServiceUnavailable, "movie not yet available")
		return
	}
	m := res.Data.(parse.SunMovie)
	// Slow phones on 3G need longer than the server's default write timeout.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(10 * time.Minute))
	h := w.Header()
	h.Set("Content-Type", "video/mp4")
	h.Set("X-Data-Time", m.Time.Format(time.RFC3339))
	if r.URL.Query().Get("t") == strconv.FormatInt(m.Time.Unix(), 10) {
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", cacheSlow)
	}
	http.ServeContent(w, r, band+".mp4", m.Time, bytes.NewReader(m.Bytes))
}

func isMovie(file string) (string, bool) {
	if b, ok := strings.CutSuffix(file, ".mp4"); ok {
		return b, true
	}
	return "", false
}

// ---------- local sky (part of /v1/aurora/point) ----------

// localSky is everything about the PLACE that doesn't depend on a feed:
// computed astronomy and the documented Kp rule of thumb.
type localSky struct {
	GeomagneticLat float64     `json:"geomagneticLat"`
	KpNeeded       float64     `json:"kpNeeded"`
	Reachable      bool        `json:"reachable"`
	SunElevation   float64     `json:"sunElevation"`
	SunAzimuth     float64     `json:"sunAzimuth"`
	Moon           aurora.Moon `json:"moon"`
	MoonPhase      string      `json:"moonPhase"`
	// Darkness tonight from the outlook machinery (next dark window).
	NextDarkStart *time.Time `json:"nextDarkStart"`
	NextDarkEnd   *time.Time `json:"nextDarkEnd"`
	DarkNow       bool       `json:"darkNow"`
}

func (s *Server) localSky(lat, lon int) localSky {
	now := s.Now()
	gm := aurora.GeomagneticLatitude(float64(lat), float64(lon))
	need, ok := aurora.KpNeeded(gm)
	m := aurora.MoonAt(now, float64(lat), float64(lon))
	se, sa := aurora.SunPosition(now, float64(lat), float64(lon))
	ls := localSky{
		GeomagneticLat: math.Round(gm*10) / 10, KpNeeded: need, Reachable: ok,
		SunElevation: math.Round(se*10) / 10, SunAzimuth: math.Round(sa*10) / 10,
		Moon: m, MoonPhase: aurora.MoonPhaseName(m),
	}
	ls.DarkNow = ls.SunElevation < -12
	start, end := aurora.NextDark(now, float64(lat), float64(lon), 36*time.Hour)
	ls.NextDarkStart, ls.NextDarkEnd = start, end
	return ls
}

// ---------- /v1/aurora/history ----------

// auroraHistory returns the OVATION runs SolarRadar recorded (compact cells,
// base64: repeated uint16 LE index + uint8 probability, cells ≥ history.MinProb).
func (s *Server) auroraHistory(w http.ResponseWriter, r *http.Request) {
	hours := hoursParam(r, 3, 12)
	step := 15
	if v, err := strconv.Atoi(r.URL.Query().Get("step")); err == nil && v >= 5 && v <= 60 {
		step = v
	}
	var out struct {
		Hours    int             `json:"hours"`
		StepMin  int             `json:"stepMinutes"`
		MinProb  int             `json:"minProb"`
		Layout   string          `json:"layout"`
		Frames   []history.Frame `json:"frames"`
		Recorded bool            `json:"recorded"`
	}
	out.Hours, out.StepMin, out.MinProb = hours, step, history.MinProb
	out.Layout = "cells: base64 of repeated [uint16 LE index, uint8 prob]; index = lon*181 + (lat+90)"
	out.Frames = []history.Frame{}
	if s.History != nil {
		out.Recorded = true
		out.Frames = s.History.Frames(s.Now().Add(-time.Duration(hours)*time.Hour), time.Duration(step)*time.Minute)
	}
	writeJSON(w, 200, "public, max-age=60, s-maxage=120", out)
}

// ---------- /v1/sky/nearby: clearer skies within a drive ----------

type nearbyPoint struct {
	Lat       int     `json:"lat"`
	Lon       int     `json:"lon"`
	Km        int     `json:"km"`
	Bearing   int     `json:"bearing"`
	Compass   string  `json:"compass"`
	CloudNow  *int    `json:"cloudNow"`
	CloudDark *int    `json:"cloudDark"` // mean over tonight's dark window at the CENTRE
	KpNeeded  float64 `json:"kpNeeded"`
	Reachable bool    `json:"reachable"`
	Level     string  `json:"level,omitempty"` // live OVATION verdict (if model fresh/stale)
	Overhead  int     `json:"overhead"`
	Horizon   int     `json:"horizon"`
	IsCenter  bool    `json:"isCenter"`
}

var compass16 = []string{"N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"}

func distBearing(lat1, lon1, lat2, lon2 float64) (float64, float64) {
	r := math.Pi / 180
	p1, p2, dl := lat1*r, lat2*r, (lon2-lon1)*r
	c := math.Sin(p1)*math.Sin(p2) + math.Cos(p1)*math.Cos(p2)*math.Cos(dl)
	d := math.Acos(math.Max(-1, math.Min(1, c))) * 6371
	b := math.Atan2(math.Sin(dl)*math.Cos(p2), math.Cos(p1)*math.Sin(p2)-math.Sin(p1)*math.Cos(p2)*math.Cos(dl)) / r
	return d, math.Mod(b+360, 360)
}

func (s *Server) skyNearby(w http.ResponseWriter, r *http.Request) {
	lat, lon, ok := latLon(w, r)
	if !ok {
		return
	}
	now := s.Now()
	var out struct {
		Status    string        `json:"status"` // ok | unavailable
		Lat       int           `json:"lat"`
		Lon       int           `json:"lon"`
		DarkStart *time.Time    `json:"darkStart"`
		DarkEnd   *time.Time    `json:"darkEnd"`
		Window    string        `json:"window"` // what cloudDark averages over
		Points    []nearbyPoint `json:"points"`
		Best      *int          `json:"best"` // index into points, or null
		Model     string        `json:"model"`
		Aurora    feedView      `json:"aurora"`
	}
	out.Lat, out.Lon, out.Status, out.Points = lat, lon, "unavailable", []nearbyPoint{}
	out.DarkStart, out.DarkEnd = aurora.NextDark(now, float64(lat), float64(lon), 36*time.Hour)
	from, to := now, now.Add(6*time.Hour)
	out.Window = "next 6 hours (no dark sky soon)"
	if out.DarkStart != nil {
		from, to = *out.DarkStart, *out.DarkEnd
		out.Window = "tonight's dark hours"
	}
	var ov *parse.Ovation
	out.Aurora, _ = s.view("ovation")
	if res := s.Hub.State("ovation").Get(); res != nil && out.Aurora.Status != feeds.Down {
		o := res.Data.(parse.Ovation)
		ov = &o
	}
	if s.Weather == nil {
		writeJSON(w, 200, cacheSeries, out)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	pts, err := s.Weather.CloudsAround(ctx, lat, lon)
	if err != nil {
		writeJSON(w, 200, cacheSeries, out)
		return
	}
	out.Status, out.Model = "ok", "Open-Meteo best-match forecast"
	center := -1
	for _, p := range pts {
		km, br := distBearing(float64(lat), float64(lon), float64(p.Lat), float64(p.Lon))
		np := nearbyPoint{Lat: p.Lat, Lon: p.Lon, Km: int(math.Round(km)), Bearing: int(math.Round(br)), IsCenter: p.Lat == lat && p.Lon == lon}
		np.Compass = compass16[int(math.Round(br/22.5))%16]
		gm := aurora.GeomagneticLatitude(float64(p.Lat), float64(p.Lon))
		np.KpNeeded, np.Reachable = aurora.KpNeeded(gm)
		sum, n := 0, 0
		for _, h := range p.Hours {
			if now.Sub(h.Time) >= 0 && now.Sub(h.Time) < time.Hour {
				v := h.Total
				np.CloudNow = &v
			}
			if !h.Time.Before(from.Truncate(time.Hour)) && h.Time.Before(to) {
				sum += h.Total
				n++
			}
		}
		if n > 0 {
			m := int(math.Round(float64(sum) / float64(n)))
			np.CloudDark = &m
		}
		if ov != nil {
			v := aurora.Evaluate(*ov, p.Lat, p.Lon, now)
			np.Level, np.Overhead, np.Horizon = string(v.Level), v.Overhead, v.Horizon
		}
		if np.IsCenter {
			center = len(out.Points)
		}
		out.Points = append(out.Points, np)
	}
	// Recommend the clearest point (tie: lower Kp needed), only if it is at
	// least 20 percentage points clearer than here. Unknown clouds never win.
	if center >= 0 && out.Points[center].CloudDark != nil {
		here := *out.Points[center].CloudDark
		best := -1
		for i, p := range out.Points {
			if p.IsCenter || p.CloudDark == nil {
				continue
			}
			if best < 0 || *p.CloudDark < *out.Points[best].CloudDark ||
				(*p.CloudDark == *out.Points[best].CloudDark && p.KpNeeded < out.Points[best].KpNeeded) {
				best = i
			}
		}
		if best >= 0 && here-*out.Points[best].CloudDark >= 20 {
			out.Best = &best
		}
	}
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- /v1/kp/verification ----------

func (s *Server) kpVerification(w http.ResponseWriter, r *http.Request) {
	days := 14
	if v, err := strconv.Atoi(r.URL.Query().Get("days")); err == nil && v >= 1 && v <= 60 {
		days = v
	}
	if s.Verify == nil {
		writeJSON(w, 200, cacheSlow, map[string]any{"tracking": false, "bins": []any{}})
		return
	}
	rep := s.Verify.Report(days)
	writeJSON(w, 200, cacheSlow, struct {
		Tracking bool `json:"tracking"`
		Days     int  `json:"days"`
		verify.Report
	}{true, days, rep})
}

// ---------- /v1/aurora/month: 27-day trip planner ----------

func (s *Server) auroraMonth(w http.ResponseWriter, r *http.Request) {
	lat, lon, ok := latLon(w, r)
	if !ok {
		return
	}
	var out struct {
		feedView
		Issued    *time.Time          `json:"issued"`
		Lat       int                 `json:"lat"`
		Lon       int                 `json:"lon"`
		KpNeeded  float64             `json:"kpNeeded"`
		Reachable bool                `json:"reachable"`
		Nights    []aurora.MonthNight `json:"nights"`
	}
	out.Lat, out.Lon, out.Nights = lat, lon, []aurora.MonthNight{}
	out.KpNeeded, out.Reachable = aurora.KpNeeded(aurora.GeomagneticLatitude(float64(lat), float64(lon)))
	var res *parse.Result
	out.feedView, res = s.view("outlook27")
	if res != nil {
		o := res.Data.(parse.Outlook27)
		out.Issued = ptr(o.Issued)
		today := s.Now().Format("2006-01-02")
		var days []struct {
			Date  string
			MaxKp float64
		}
		for _, d := range o.Days {
			if d.Date >= today {
				days = append(days, struct {
					Date  string
					MaxKp float64
				}{d.Date, d.MaxKp})
			}
		}
		out.Nights = aurora.BuildMonth(days, lat, lon, s.Now())
	}
	writeJSON(w, 200, cacheHour, out)
}

// ---------- /v1/space/stormprob ----------

func (s *Server) stormProb(w http.ResponseWriter, _ *http.Request) {
	var out struct {
		feedView
		Issued *time.Time           `json:"issued"`
		Days   []parse.StormProbDay `json:"days"`
	}
	var res *parse.Result
	out.feedView, res = s.view("geomag3")
	out.Days = []parse.StormProbDay{}
	if res != nil {
		p := res.Data.(parse.StormProbs)
		out.Issued, out.Days = ptr(p.Issued), p.Days
	}
	writeJSON(w, 200, cacheSlow, out)
}
