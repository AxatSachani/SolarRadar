// Package api serves SolarRadar's read-only JSON API. It only ever reads
// normalized state from feeds.Hub — it never talks to upstream providers.
// Response shapes are documented in SPEC.md and mirrored in web/lib/types.ts.
package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"solarradar/ingest/internal/aurora"
	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/history"
	"solarradar/ingest/internal/ondemand"
	"solarradar/ingest/internal/parse"
	"solarradar/ingest/internal/physics"
	"solarradar/ingest/internal/push"
	"solarradar/ingest/internal/sightings"
	"solarradar/ingest/internal/verify"
)

type Server struct {
	Hub            *feeds.Hub
	Log            *slog.Logger
	AllowedOrigins []string
	// TrustProxy: "" (direct), ProxyXFF (behind our Caddy) or ProxyCloudflare.
	TrustProxy string
	Now        func() time.Time
	Version    string
	Weather    *ondemand.Client  // Open-Meteo clouds + geocoding (nil = unavailable)
	Images     *ondemand.Client  // NOAA image frames (nil = unavailable)
	Push       *push.Service     // web push alerts (nil = disabled)
	History    *history.Recorder // OVATION replay (nil = unavailable)
	Verify     *verify.Tracker   // NOAA Kp forecast skill (nil = unavailable)
	Sightings  *sightings.Store  // visitor aurora reports (nil = disabled)
}

// Handler builds the full routed handler.
func (s *Server) Handler() http.Handler {
	if s.Now == nil {
		s.Now = func() time.Time { return time.Now().UTC() }
	}
	rl := newRateLimiter(240, 60, s.TrustProxy)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Write([]byte("ok\n"))
	})
	mux.HandleFunc("GET /v1/health", s.health)
	mux.HandleFunc("GET /v1/now", s.now)
	mux.HandleFunc("GET /v1/kp", s.kp)
	mux.HandleFunc("GET /v1/solarwind", s.solarWind)
	mux.HandleFunc("GET /v1/xray", s.xray)
	mux.HandleFunc("GET /v1/alerts", s.alerts)
	mux.Handle("GET /v1/aurora/point", rl.wrap(http.HandlerFunc(s.auroraPoint)))
	mux.HandleFunc("GET /v1/aurora/grid", s.auroraGrid)
	mux.HandleFunc("GET /v1/sun/{file}", s.sunImage)
	s.routesV2(mux, rl)
	s.routesPush(mux, newRateLimiter(20, 10, s.TrustProxy))
	s.routesSightings(mux, newRateLimiter(6, 3, s.TrustProxy))
	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) { writeError(w, http.StatusNotFound, "not found") })
	return s.withCommon(mux)
}

// ---------- helpers ----------

func writeJSON(w http.ResponseWriter, code int, cache string, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if cache != "" {
		w.Header().Set("Cache-Control", cache)
	}
	w.WriteHeader(code)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	enc.Encode(v)
}

func writeError(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, "no-store", map[string]string{"error": msg})
}

// Cache policies. s-maxage is for the CDN; stale-while-revalidate keeps
// storm-night spikes off the origin. Values are short because freshness is
// the product.
const (
	cacheLive   = "public, max-age=30, s-maxage=30, stale-while-revalidate=60"
	cacheSeries = "public, max-age=60, s-maxage=60, stale-while-revalidate=120"
	cacheSlow   = "public, max-age=300, s-maxage=300, stale-while-revalidate=600"
)

// feedView is how every API block reports provenance: a status and the data's
// own timestamp, so the UI can always render "as of …" (§2.3).
type feedView struct {
	Status   feeds.Status `json:"status"`
	DataTime *time.Time   `json:"dataTime"`
	AgeSec   *int64       `json:"ageSeconds"`
}

func (s *Server) view(id string) (feedView, *parse.Result) {
	st := s.Hub.State(id)
	h := st.Health(s.Now())
	return feedView{Status: h.Status, DataTime: h.DataTime, AgeSec: h.DataAgeSec}, st.Get()
}

func hoursParam(r *http.Request, def, max int) int {
	h, err := strconv.Atoi(r.URL.Query().Get("hours"))
	if err != nil || h < 1 {
		return def
	}
	if h > max {
		return max
	}
	return h
}

// ---------- /v1/health ----------

func (s *Server) health(w http.ResponseWriter, _ *http.Request) {
	now := s.Now()
	out := struct {
		Version     string         `json:"version"`
		GeneratedAt time.Time      `json:"generatedAt"`
		Feeds       []feeds.Health `json:"feeds"`
	}{Version: s.Version, GeneratedAt: now}
	for _, st := range s.Hub.All() {
		out.Feeds = append(out.Feeds, st.Health(now))
	}
	writeJSON(w, 200, "no-store", out)
}

// ---------- /v1/now ----------

type kpNow struct {
	feedView
	Latest *parse.KpPoint `json:"latest"` // newest observed 3-hour value
}

type kpEstimate struct {
	feedView
	Latest *parse.KpPoint `json:"latest"` // 1-minute estimate (label as estimate)
}

type kpOutlook struct {
	feedView
	Max24h *parse.KpPoint `json:"max24h"` // highest estimated/predicted bin in the next 24 h
}

type solarWindNow struct {
	Plasma     feedView   `json:"plasma"`
	Mag        feedView   `json:"mag"`
	Speed      *float64   `json:"speed"`
	Density    *float64   `json:"density"`
	PlasmaTime *time.Time `json:"plasmaTime"`
	Bt         *float64   `json:"bt"`
	BzGSM      *float64   `json:"bzGsm"`
	MagTime    *time.Time `json:"magTime"`
	Spacecraft string     `json:"spacecraft,omitempty"`
}

type xrayNow struct {
	feedView
	Class     string             `json:"class,omitempty"`
	Flux      *float64           `json:"flux"`
	Time      *time.Time         `json:"time"`
	Satellite int                `json:"satellite,omitempty"`
	Flares    feedView           `json:"flaresFeed"`
	Latest    *parse.FlareStatus `json:"latestFlare"`
}

type scalesNow struct {
	feedView
	Days []parse.ScaleDay `json:"days"`
}

type alertsNow struct {
	feedView
	Items []parse.Alert `json:"items"`
}

type sunNow struct {
	Band        string       `json:"band"`
	Label       string       `json:"label"`
	Description string       `json:"description"`
	Status      feeds.Status `json:"status"`
	Time        *time.Time   `json:"time"`
	URL         string       `json:"url"`
	MovieURL    string       `json:"movieUrl,omitempty"` // 48 h SDO movie, 512 px
	MovieTime   *time.Time   `json:"movieTime,omitempty"`
	MovieBytes  int          `json:"movieBytes,omitempty"`
}

type nowResponse struct {
	GeneratedAt time.Time    `json:"generatedAt"`
	Kp          kpNow        `json:"kp"`
	KpEstimate  kpEstimate   `json:"kpEstimate"`
	KpOutlook   kpOutlook    `json:"kpOutlook"`
	SolarWind   solarWindNow `json:"solarWind"`
	Xray        xrayNow      `json:"xray"`
	Scales      scalesNow    `json:"scales"`
	Alerts      alertsNow    `json:"alerts"`
	Aurora      feedView     `json:"aurora"` // OVATION model health (verdict + map)
	Drivers     drivers      `json:"drivers"`
	HemiPower   hemiNow      `json:"hemiPower"`
	Dst         dstNow       `json:"dst"`
	Protons     protonNow    `json:"protons"`
	F107        f107Now      `json:"f107"`
	CMEs        cmeNow       `json:"cmes"`
	Sun         []sunNow     `json:"sun"`
	Attribution []string     `json:"attribution"`
}

var attribution = []string{
	"Data: NOAA Space Weather Prediction Center",
	"Images courtesy of NASA/SDO and the AIA, EVE, and HMI science teams",
	"CME analyses: NASA CCMC DONKI (Space Weather Database Of Notifications, Knowledge, Information)",
	"Weather and place search: Open-Meteo.com (CC BY 4.0)",
}

func ptr[T any](v T) *T { return &v }

func (s *Server) buildNow() nowResponse {
	now := s.Now()
	out := nowResponse{GeneratedAt: now, Attribution: attribution}
	out.Aurora, _ = s.view("ovation")
	s.fillSecondWave(&out)

	var r *parse.Result
	out.Kp.feedView, r = s.view("kp_3h")
	if r != nil {
		if p, ok := r.Data.(parse.KpSeries).Latest(); ok {
			out.Kp.Latest = &p
		}
	}
	out.KpEstimate.feedView, r = s.view("kp_1m")
	if r != nil {
		if p, ok := r.Data.(parse.KpSeries).Latest(); ok {
			out.KpEstimate.Latest = &p
		}
	}
	out.KpOutlook.feedView, r = s.view("kp_forecast")
	if r != nil {
		var best *parse.KpPoint
		for _, p := range r.Data.(parse.KpSeries).Points {
			// Bins that overlap [now, now+24h) and are not yet observed.
			end := p.Time.Add(time.Duration(p.BinMinutes) * time.Minute)
			if p.Kind == parse.KpObserved || !end.After(now) || !p.Time.Before(now.Add(24*time.Hour)) {
				continue
			}
			if best == nil || p.Kp > best.Kp {
				best = ptr(p)
			}
		}
		out.KpOutlook.Max24h = best
	}

	var wr, mr *parse.Result
	out.SolarWind.Plasma, wr = s.view("wind")
	out.SolarWind.Mag, mr = s.view("mag")
	if wr != nil {
		pts := wr.Data.(parse.WindSeries).Points
		// Newest point that actually has a value for each field (no carrying
		// a value forward under a newer timestamp).
		for i := len(pts) - 1; i >= 0; i-- {
			if pts[i].Speed != nil {
				out.SolarWind.Speed, out.SolarWind.Density = pts[i].Speed, pts[i].Density
				out.SolarWind.PlasmaTime = ptr(pts[i].Time)
				out.SolarWind.Spacecraft = pts[i].Source
				break
			}
		}
	}
	if mr != nil {
		pts := mr.Data.(parse.MagSeries).Points
		for i := len(pts) - 1; i >= 0; i-- {
			if pts[i].BzGSM != nil {
				out.SolarWind.Bt, out.SolarWind.BzGSM = pts[i].Bt, pts[i].BzGSM
				out.SolarWind.MagTime = ptr(pts[i].Time)
				if out.SolarWind.Spacecraft == "" {
					out.SolarWind.Spacecraft = pts[i].Source
				}
				break
			}
		}
	}

	out.Xray.feedView, r = s.view("xrays")
	if r != nil {
		xs := r.Data.(parse.XraySeries)
		last := xs.Points[len(xs.Points)-1]
		out.Xray.Class, out.Xray.Flux, out.Xray.Time, out.Xray.Satellite = last.Class, ptr(last.Flux), ptr(last.Time), xs.Satellite
	}
	out.Xray.Flares, r = s.view("flares")
	if r != nil {
		out.Xray.Latest = ptr(r.Data.(parse.FlareStatus))
	}

	out.Scales.feedView, r = s.view("scales")
	if r != nil {
		out.Scales.Days = r.Data.(parse.Scales).Days
	}
	out.Alerts.feedView, r = s.view("alerts")
	out.Alerts.Items = []parse.Alert{}
	if r != nil {
		items := r.Data.(parse.Alerts).Items
		if len(items) > 5 {
			items = items[:5]
		}
		out.Alerts.Items = items
	}

	for _, b := range parse.SunBands {
		v, r := s.view("sun_" + b.Band)
		sn := sunNow{Band: b.Band, Label: b.Label, Description: b.Description, Status: v.Status, Time: v.DataTime}
		if r != nil {
			// Cache-busting by image time: CDN can cache each URL forever.
			sn.URL = "/v1/sun/" + b.Band + ".jpg?t=" + strconv.FormatInt(r.DataTime.Unix(), 10)
		}
		if mr := s.Hub.State("sunmovie_" + b.Band).Get(); mr != nil {
			sn.MovieURL = "/v1/sun/" + b.Band + ".mp4?t=" + strconv.FormatInt(mr.DataTime.Unix(), 10)
			sn.MovieTime = ptr(mr.DataTime)
			sn.MovieBytes = mr.Data.(parse.SunMovie).Size
		}
		out.Sun = append(out.Sun, sn)
	}
	return out
}

func (s *Server) now(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, cacheLive, s.buildNow())
}

// ---------- /v1/kp ----------

func (s *Server) kp(w http.ResponseWriter, _ *http.Request) {
	type block struct {
		feedView
		Points []parse.KpPoint `json:"points"`
	}
	var out struct {
		Observed  block `json:"observed"`
		Forecast  block `json:"forecast"`
		Estimated block `json:"estimated"`
	}
	fill := func(b *block, id string, since time.Time) {
		var r *parse.Result
		b.feedView, r = s.view(id)
		b.Points = []parse.KpPoint{}
		if r != nil {
			for _, p := range r.Data.(parse.KpSeries).Points {
				if !p.Time.Before(since) {
					b.Points = append(b.Points, p)
				}
			}
		}
	}
	now := s.Now()
	fill(&out.Observed, "kp_3h", now.Add(-8*24*time.Hour))
	fill(&out.Forecast, "kp_forecast", now.Add(-8*24*time.Hour))
	fill(&out.Estimated, "kp_1m", now.Add(-6*time.Hour))
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- /v1/solarwind ----------

type windRow struct {
	Time    time.Time `json:"time"`
	Speed   *float64  `json:"speed"`
	Density *float64  `json:"density"`
	Bt      *float64  `json:"bt"`
	ByGSM   *float64  `json:"byGsm"`
	BzGSM   *float64  `json:"bzGsm"`
	// Coupling: Newell, from this minute's v, By, Bz — null unless all three exist.
	Coupling *float64 `json:"coupling"`
}

func (s *Server) solarWind(w http.ResponseWriter, r *http.Request) {
	hours := hoursParam(r, 6, 24)
	since := s.Now().Add(-time.Duration(hours) * time.Hour)
	var out struct {
		Hours      int       `json:"hours"`
		Plasma     feedView  `json:"plasma"`
		Mag        feedView  `json:"mag"`
		Spacecraft []string  `json:"spacecraft"`
		Points     []windRow `json:"points"`
	}
	out.Hours = hours
	var wr, mr *parse.Result
	out.Plasma, wr = s.view("wind")
	out.Mag, mr = s.view("mag")
	rows := map[int64]*windRow{}
	craft := map[string]bool{}
	get := func(t time.Time) *windRow {
		k := t.Truncate(time.Minute).Unix()
		if rows[k] == nil {
			rows[k] = &windRow{Time: t.Truncate(time.Minute)}
		}
		return rows[k]
	}
	if wr != nil {
		for _, p := range wr.Data.(parse.WindSeries).Points {
			if p.Time.Before(since) {
				continue
			}
			row := get(p.Time)
			row.Speed, row.Density = p.Speed, p.Density
			craft[p.Source] = true
		}
	}
	if mr != nil {
		for _, p := range mr.Data.(parse.MagSeries).Points {
			if p.Time.Before(since) {
				continue
			}
			row := get(p.Time)
			row.Bt, row.ByGSM, row.BzGSM = p.Bt, p.ByGSM, p.BzGSM
			craft[p.Source] = true
		}
	}
	out.Points = make([]windRow, 0, len(rows))
	for _, v := range rows {
		if v.Speed != nil && v.ByGSM != nil && v.BzGSM != nil {
			v.Coupling = round2(physics.NewellCoupling(*v.Speed, *v.ByGSM, *v.BzGSM))
		}
		out.Points = append(out.Points, *v)
	}
	sortRows(out.Points)
	for c := range craft {
		out.Spacecraft = append(out.Spacecraft, c)
	}
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- /v1/xray ----------

func (s *Server) xray(w http.ResponseWriter, r *http.Request) {
	hours := hoursParam(r, 24, 24)
	since := s.Now().Add(-time.Duration(hours) * time.Hour)
	var out struct {
		feedView
		Hours     int               `json:"hours"`
		Satellite int               `json:"satellite"`
		Points    []parse.XrayPoint `json:"points"`
	}
	var res *parse.Result
	out.feedView, res = s.view("xrays")
	out.Hours, out.Points = hours, []parse.XrayPoint{}
	if res != nil {
		xs := res.Data.(parse.XraySeries)
		out.Satellite = xs.Satellite
		for _, p := range xs.Points {
			if !p.Time.Before(since) {
				out.Points = append(out.Points, p)
			}
		}
	}
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- /v1/alerts ----------

func (s *Server) alerts(w http.ResponseWriter, _ *http.Request) {
	var out alertsNow
	var r *parse.Result
	out.feedView, r = s.view("alerts")
	out.Items = []parse.Alert{}
	if r != nil {
		out.Items = r.Data.(parse.Alerts).Items
	}
	writeJSON(w, 200, cacheSlow, out)
}

// ---------- /v1/aurora/point ----------

// parseCoord accepts a decimal degree and ROUNDS it to an integer. The browser
// already rounds (DECISIONS D-006); rounding again here guarantees we never
// compute — or cache — anything finer than 1°.
func parseCoord(s string, lo, hi float64) (int, bool) {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || f != f || f < lo || f > hi {
		return 0, false
	}
	if f < 0 {
		return int(f - 0.5), true
	}
	return int(f + 0.5), true
}

func (s *Server) auroraPoint(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lat, ok1 := parseCoord(q.Get("lat"), -90, 90)
	lon, ok2 := parseCoord(q.Get("lon"), -180, 360)
	if !ok1 || !ok2 {
		writeError(w, http.StatusBadRequest, "lat must be -90..90 and lon -180..360")
		return
	}
	if lon > 180 {
		lon -= 360
	}
	if lon == -180 {
		lon = 180
	}
	v, res := s.view("ovation")
	var out struct {
		feedView
		Verdict *aurora.Verdict `json:"verdict"`
		Local   localSky        `json:"local"`
	}
	out.feedView = v
	out.Local = s.localSky(lat, lon)
	if res != nil && v.Status != feeds.Down {
		ver := aurora.Evaluate(res.Data.(parse.Ovation), lat, lon, s.Now())
		out.Verdict = &ver
	}
	// A verdict built on stale or missing data is still returned with its
	// status; the UI must show the warning. Down => no verdict at all.
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- /v1/aurora/grid ----------

func (s *Server) auroraGrid(w http.ResponseWriter, _ *http.Request) {
	v, res := s.view("ovation")
	var out struct {
		feedView
		ObservationTime *time.Time `json:"observationTime"`
		ForecastTime    *time.Time `json:"forecastTime"`
		Lons            int        `json:"lons"`
		Lats            int        `json:"lats"`
		Layout          string     `json:"layout"`
		Data            string     `json:"data"` // base64 bytes, probability 0–100
	}
	out.feedView = v
	out.Lons, out.Lats = parse.OvationLons, parse.OvationLats
	out.Layout = "index = lon*181 + (lat+90); lon 0..359 east, lat -90..90"
	if res != nil {
		o := res.Data.(parse.Ovation)
		out.ObservationTime, out.ForecastTime = ptr(o.ObservationTime), ptr(o.ForecastTime)
		out.Data = base64.StdEncoding.EncodeToString(o.Grid)
	}
	writeJSON(w, 200, cacheSeries, out)
}

// ---------- /v1/sun/{band}.jpg ----------

func (s *Server) sunImage(w http.ResponseWriter, r *http.Request) {
	if band, ok := isMovie(r.PathValue("file")); ok {
		s.sunMovie(w, r, band)
		return
	}
	band := strings.TrimSuffix(r.PathValue("file"), ".jpg")
	st := s.Hub.State("sun_" + band)
	if st == nil {
		writeError(w, http.StatusNotFound, "unknown band")
		return
	}
	res := st.Get()
	if res == nil {
		writeError(w, http.StatusServiceUnavailable, "image not yet available")
		return
	}
	img := res.Data.(parse.SunImage)
	h := w.Header()
	h.Set("Content-Type", "image/jpeg")
	h.Set("X-Data-Time", img.Time.Format(time.RFC3339))
	if r.URL.Query().Get("t") == strconv.FormatInt(img.Time.Unix(), 10) {
		// Versioned URL from /v1/now whose version matches what we hold:
		// content for this exact URL never changes, so the CDN keeps it forever.
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", cacheSlow)
	}
	http.ServeContent(w, r, band+".jpg", img.Time, bytes.NewReader(img.Bytes))
}

func ftoa(f float64) string { return strconv.FormatFloat(f, 'f', -1, 64) }
