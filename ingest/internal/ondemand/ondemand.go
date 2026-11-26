// Package ondemand fetches per-location data that cannot be polled on a fixed
// schedule (there are 65,160 possible 1° cells): cloud cover forecasts and
// place-name search, both from Open-Meteo (SOURCES.md, DECISIONS D-014).
//
// Upstream load stays bounded regardless of user count:
//   - every request is keyed to a 1° cell (or a normalized query) and cached;
//   - concurrent requests for the same key share one upstream call;
//   - a global token bucket caps request RATE, and a daily budget caps VOLUME;
//     beyond either we return ErrBusy and the UI says "unavailable" — never a guess.
//
// Like the scheduled feeds, only this server talks to the provider (§2.2).
package ondemand

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode"
)

var ErrBusy = errors.New("ondemand: upstream budget exhausted, try later")

type Client struct {
	HTTP        *http.Client
	UserAgent   string
	Now         func() time.Time
	ForecastURL string // default Open-Meteo; tests override
	GeocodeURL  string
	APIKey      string // Open-Meteo commercial plan key (appended as apikey=); "" = free API

	mu      sync.Mutex
	cache   map[string]*entry
	maxKeys int
	tokens  float64
	last    time.Time
	rate    float64 // tokens per second
	burst   float64
	day     string
	usedDay int
	budget  int // upstream calls per UTC day
}

type entry struct {
	done    chan struct{}
	val     any
	err     error
	expires time.Time
}

func New(ua string) *Client {
	return &Client{
		HTTP:        &http.Client{Timeout: 10 * time.Second},
		UserAgent:   ua,
		Now:         func() time.Time { return time.Now().UTC() },
		ForecastURL: "https://api.open-meteo.com/v1/forecast",
		GeocodeURL:  "https://geocoding-api.open-meteo.com/v1/search",
		cache:       map[string]*entry{},
		maxKeys:     20000,
		rate:        2, // req/s sustained
		burst:       10,
		tokens:      10,
		budget:      8000, // Open-Meteo free tier is 10k/day; keep headroom
	}
}

// allowLocked takes `cost` upstream tokens (rate) and budget units. Caller holds mu.
func (c *Client) allowLocked(now time.Time, cost int) bool {
	if d := now.Format("2006-01-02"); d != c.day {
		c.day, c.usedDay = d, 0
	}
	if c.usedDay+cost > c.budget {
		return false
	}
	if !c.last.IsZero() {
		c.tokens = math.Min(c.burst, c.tokens+now.Sub(c.last).Seconds()*c.rate)
	}
	c.last = now
	need := math.Min(float64(cost), c.burst) // a big request may use the whole burst
	if c.tokens < need {
		return false
	}
	c.tokens -= need
	c.usedDay += cost
	return true
}

// get returns the cached value for key or runs fetch once (shared by all
// concurrent callers). Errors are cached briefly so a failing upstream isn't
// hammered.
func (c *Client) get(ctx context.Context, key string, ttl time.Duration, fetch func(context.Context) (any, error)) (any, error) {
	return c.getCost(ctx, key, ttl, 1, fetch)
}

// getCost is get for requests that count as `cost` upstream calls (e.g.
// multi-location forecasts are charged per location under fair use).
func (c *Client) getCost(ctx context.Context, key string, ttl time.Duration, cost int, fetch func(context.Context) (any, error)) (any, error) {
	now := c.Now()
	c.mu.Lock()
	if e, ok := c.cache[key]; ok {
		select {
		case <-e.done:
			if now.Before(e.expires) {
				c.mu.Unlock()
				return e.val, e.err
			}
		default: // in flight: wait for it
			c.mu.Unlock()
			select {
			case <-e.done:
				return e.val, e.err
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
	}
	if !c.allowLocked(now, cost) {
		c.mu.Unlock()
		return nil, ErrBusy
	}
	if len(c.cache) >= c.maxKeys {
		c.evictLocked(now)
	}
	e := &entry{done: make(chan struct{})}
	c.cache[key] = e
	c.mu.Unlock()

	// Detached from the caller's context: other waiters depend on this call.
	fctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	v, err := fetch(fctx)
	c.mu.Lock()
	e.val, e.err = v, err
	if err != nil {
		e.expires = c.Now().Add(time.Minute)
	} else {
		e.expires = c.Now().Add(ttl)
	}
	close(e.done)
	c.mu.Unlock()
	return v, err
}

func (c *Client) evictLocked(now time.Time) {
	// Drop expired entries; if still full, drop an arbitrary tenth.
	for k, e := range c.cache {
		select {
		case <-e.done:
			if now.After(e.expires) {
				delete(c.cache, k)
			}
		default:
		}
	}
	n := len(c.cache) / 10
	for k, e := range c.cache {
		if len(c.cache) < c.maxKeys || n <= 0 {
			break
		}
		select {
		case <-e.done:
			delete(c.cache, k)
			n--
		default:
		}
	}
}

func (c *Client) fetchJSON(ctx context.Context, u string, into any) error {
	if c.APIKey != "" {
		// Open-Meteo requires the key as a query parameter; our errors never
		// contain URLs, so it can't leak to clients or /v1/health.
		u += "&apikey=" + url.QueryEscape(c.APIKey)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", c.UserAgent)
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return errors.New("upstream unreachable") // no URL in errors that reach clients
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
		return fmt.Errorf("upstream HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(into)
}

// ---------- clouds ----------

type CloudHour struct {
	Time  time.Time `json:"time"`
	Total int       `json:"total"` // %
	Low   int       `json:"low"`
	Mid   int       `json:"mid"`
	High  int       `json:"high"`
	// Conditions for people standing outside (same request, no extra calls).
	// Each is null when the provider didn't send a valid value.
	TempC      *float64 `json:"tempC"`
	FeelsC     *float64 `json:"feelsC"`
	WindKmh    *float64 `json:"windKmh"`
	GustKmh    *float64 `json:"gustKmh"`
	PrecipProb *int     `json:"precipProb"` // %
	VisKm      *float64 `json:"visKm"`
}

type Clouds struct {
	Lat       int         `json:"lat"`
	Lon       int         `json:"lon"`
	Timezone  string      `json:"timezone"` // IANA zone at the place (for local times)
	UTCOffset int         `json:"utcOffsetSeconds"`
	FetchedAt time.Time   `json:"fetchedAt"`
	Hours     []CloudHour `json:"hours"`
	Model     string      `json:"model"`
}

// ParseClouds parses an Open-Meteo hourly forecast. Times are either unix
// seconds (timeformat=unixtime — what we request: absolute, so a daylight-
// saving change inside the window can't shift hours) or ISO wall times in the
// response's zone (only used with timezone=GMT, where the offset is 0).
func ParseClouds(b []byte, lat, lon int, fetched time.Time) (Clouds, error) {
	var raw struct {
		Timezone string `json:"timezone"`
		Offset   int    `json:"utc_offset_seconds"`
		Hourly   struct {
			Time  []json.RawMessage `json:"time"`
			Total []*int            `json:"cloud_cover"`
			Low   []*int            `json:"cloud_cover_low"`
			Mid   []*int            `json:"cloud_cover_mid"`
			High  []*int            `json:"cloud_cover_high"`
			Temp  []*float64        `json:"temperature_2m"`
			Feels []*float64        `json:"apparent_temperature"`
			Wind  []*float64        `json:"wind_speed_10m"`
			Gust  []*float64        `json:"wind_gusts_10m"`
			Prec  []*float64        `json:"precipitation_probability"`
			Vis   []*float64        `json:"visibility"`
		} `json:"hourly"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return Clouds{}, fmt.Errorf("clouds: %w", err)
	}
	h := raw.Hourly
	n := len(h.Time)
	if n == 0 || len(h.Total) != n || len(h.Low) != n || len(h.Mid) != n || len(h.High) != n {
		return Clouds{}, errors.New("clouds: malformed hourly arrays")
	}
	out := Clouds{Lat: lat, Lon: lon, Timezone: raw.Timezone, UTCOffset: raw.Offset, FetchedAt: fetched, Model: "Open-Meteo best-match forecast"}
	ok := func(p *int) bool { return p != nil && *p >= 0 && *p <= 100 }
	for i := 0; i < n; i++ {
		var t time.Time
		var unix int64
		var iso string
		if json.Unmarshal(h.Time[i], &unix) == nil {
			t = time.Unix(unix, 0).UTC()
		} else if json.Unmarshal(h.Time[i], &iso) == nil {
			lt, err := time.ParseInLocation("2006-01-02T15:04", iso, time.UTC)
			if err != nil {
				continue
			}
			t = lt.Add(-time.Duration(raw.Offset) * time.Second)
		} else {
			continue
		}
		if !ok(h.Total[i]) || !ok(h.Low[i]) || !ok(h.Mid[i]) || !ok(h.High[i]) {
			continue // a gap stays a gap
		}
		ch := CloudHour{Time: t, Total: *h.Total[i], Low: *h.Low[i], Mid: *h.Mid[i], High: *h.High[i]}
		// Optional weather: range-checked; out of range or missing → null.
		ch.TempC = opt(h.Temp, i, -90, 60)
		ch.FeelsC = opt(h.Feels, i, -110, 70)
		ch.WindKmh = opt(h.Wind, i, 0, 400)
		ch.GustKmh = opt(h.Gust, i, 0, 500)
		if p := opt(h.Prec, i, 0, 100); p != nil {
			v := int(math.Round(*p))
			ch.PrecipProb = &v
		}
		if v := opt(h.Vis, i, 0, 500_000); v != nil {
			km := math.Round(*v/100) / 10
			ch.VisKm = &km
		}
		out.Hours = append(out.Hours, ch)
	}
	if len(out.Hours) == 0 {
		return Clouds{}, errors.New("clouds: no valid hours")
	}
	return out, nil
}

// opt returns arr[i] if present and within [lo, hi], else nil.
func opt(arr []*float64, i int, lo, hi float64) *float64 {
	if i >= len(arr) || arr[i] == nil || math.IsNaN(*arr[i]) || *arr[i] < lo || *arr[i] > hi {
		return nil
	}
	v := *arr[i]
	return &v
}

const weatherVars = "cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,precipitation_probability,visibility"

// Clouds returns the hourly cloud forecast for a 1° cell (cached 1 h).
func (c *Client) Clouds(ctx context.Context, lat, lon int) (Clouds, error) {
	key := fmt.Sprintf("c:%d:%d", lat, lon)
	v, err := c.get(ctx, key, time.Hour, func(ctx context.Context) (any, error) {
		q := url.Values{}
		q.Set("latitude", fmt.Sprint(lat))
		q.Set("longitude", fmt.Sprint(lon))
		q.Set("hourly", weatherVars)
		// forecast_hours (not forecast_days): with past_hours, Open-Meteo
		// ignores forecast_days and returns 16 days (seen 2026-11-26).
		q.Set("forecast_hours", "78")
		q.Set("past_hours", "3")
		q.Set("timezone", "auto") // for the zone name; times stay absolute:
		q.Set("timeformat", "unixtime")
		var raw json.RawMessage
		if err := c.fetchJSON(ctx, c.ForecastURL+"?"+q.Encode(), &raw); err != nil {
			return nil, err
		}
		return ParseClouds(raw, lat, lon, c.Now())
	})
	if err != nil {
		return Clouds{}, err
	}
	return v.(Clouds), nil
}

// ---------- place search ----------

type Place struct {
	Name        string  `json:"name"`
	Admin1      string  `json:"admin1,omitempty"`
	Country     string  `json:"country,omitempty"`
	CountryCode string  `json:"countryCode,omitempty"`
	Lat         float64 `json:"lat"`
	Lon         float64 `json:"lon"`
	Timezone    string  `json:"timezone,omitempty"`
	Population  int     `json:"population,omitempty"`
}

// NormalizeQuery lower-cases and trims a search; "" means invalid.
func NormalizeQuery(q string) string {
	q = strings.TrimSpace(strings.ToLower(q))
	if n := len([]rune(q)); n < 2 || n > 60 {
		return ""
	}
	for _, r := range q {
		if !(unicode.IsLetter(r) || unicode.IsDigit(r) || r == ' ' || r == '-' || r == '\'' || r == '.' || r == ',') {
			return ""
		}
	}
	return q
}

func ParsePlaces(b []byte) ([]Place, error) {
	var raw struct {
		Results []struct {
			Name        string   `json:"name"`
			Admin1      string   `json:"admin1"`
			Country     string   `json:"country"`
			CountryCode string   `json:"country_code"`
			Lat         *float64 `json:"latitude"`
			Lon         *float64 `json:"longitude"`
			Timezone    string   `json:"timezone"`
			Population  int      `json:"population"`
		} `json:"results"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil, fmt.Errorf("geocode: %w", err)
	}
	out := []Place{}
	for _, r := range raw.Results {
		if r.Lat == nil || r.Lon == nil || *r.Lat < -90 || *r.Lat > 90 || *r.Lon < -180 || *r.Lon > 180 || r.Name == "" {
			continue
		}
		out = append(out, Place{Name: r.Name, Admin1: r.Admin1, Country: r.Country, CountryCode: r.CountryCode, Lat: *r.Lat, Lon: *r.Lon, Timezone: r.Timezone, Population: r.Population})
	}
	return out, nil
}

// Search returns up to 8 places for a normalized query (cached 24 h).
func (c *Client) Search(ctx context.Context, q string) ([]Place, error) {
	v, err := c.get(ctx, "g:"+q, 24*time.Hour, func(ctx context.Context) (any, error) {
		p := url.Values{}
		p.Set("name", q)
		p.Set("count", "8")
		p.Set("language", "en")
		p.Set("format", "json")
		var raw json.RawMessage
		if err := c.fetchJSON(ctx, c.GeocodeURL+"?"+p.Encode(), &raw); err != nil {
			return nil, err
		}
		return ParsePlaces(raw)
	})
	if err != nil {
		return nil, err
	}
	return v.([]Place), nil
}

// ---------- generic image proxy (WSA-Enlil frames) ----------

var jpegMagic = []byte{0xFF, 0xD8, 0xFF}

// Image fetches base+name once and caches it (frames are immutable by name).
// name must already be validated by the caller against an allow-list pattern.
func (c *Client) Image(ctx context.Context, base, name string) ([]byte, error) {
	v, err := c.get(ctx, "i:"+name, 48*time.Hour, func(ctx context.Context) (any, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+name, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", c.UserAgent)
		resp, err := c.HTTP.Do(req)
		if err != nil {
			return nil, errors.New("upstream unreachable")
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, fmt.Errorf("upstream HTTP %d", resp.StatusCode)
		}
		b, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		if err != nil || len(b) < 1000 || string(b[:3]) != string(jpegMagic) {
			return nil, errors.New("not a JPEG")
		}
		return b, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]byte), nil
}

// NewNOAA is a client for NOAA image frames: generous rate, modest budget.
func NewNOAA(ua string) *Client {
	c := New(ua)
	c.rate, c.burst, c.tokens, c.budget, c.maxKeys = 20, 60, 60, 5000, 400
	return c
}

// ---------- clouds around a place (multi-location) ----------

// CloudPoint is one location of a neighbourhood cloud forecast.
type CloudPoint struct {
	Lat   int         `json:"lat"`
	Lon   int         `json:"lon"`
	Hours []CloudHour `json:"hours"`
}

// NeighbourOffsets returns the (dLat, dLon) whole-degree offsets sampled
// around a place: the cell, a ring at ~110 km, and four points at ~220 km.
// Longitude steps widen with latitude so distances stay comparable.
func NeighbourOffsets(lat int) [][2]int {
	step := int(math.Round(1 / math.Max(0.2, math.Cos(float64(lat)*math.Pi/180))))
	if step < 1 {
		step = 1
	}
	return [][2]int{
		{0, 0},
		{1, 0}, {-1, 0}, {0, step}, {0, -step},
		{1, step}, {1, -step}, {-1, step}, {-1, -step},
		{2, 0}, {-2, 0}, {0, 2 * step}, {0, -2 * step},
	}
}

func wrapLon(l int) int { return ((l+180)%360+360)%360 - 180 }

// CloudsAround fetches hourly cloud cover for the neighbourhood of a cell in
// ONE multi-location request (cached 1 h, charged per location).
func (c *Client) CloudsAround(ctx context.Context, lat, lon int) ([]CloudPoint, error) {
	offs := NeighbourOffsets(lat)
	var pts [][2]int
	for _, o := range offs {
		la := lat + o[0]
		if la < -89 || la > 89 {
			continue
		}
		pts = append(pts, [2]int{la, wrapLon(lon + o[1])})
	}
	key := fmt.Sprintf("ca:%d:%d", lat, lon)
	v, err := c.getCost(ctx, key, time.Hour, len(pts), func(ctx context.Context) (any, error) {
		lats := make([]string, len(pts))
		lons := make([]string, len(pts))
		for i, p := range pts {
			lats[i], lons[i] = fmt.Sprint(p[0]), fmt.Sprint(p[1])
		}
		q := url.Values{}
		q.Set("latitude", strings.Join(lats, ","))
		q.Set("longitude", strings.Join(lons, ","))
		q.Set("hourly", "cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high")
		q.Set("forecast_hours", "36")
		q.Set("timezone", "GMT")
		var raw []json.RawMessage
		if err := c.fetchJSON(ctx, c.ForecastURL+"?"+q.Encode(), &raw); err != nil {
			return nil, err
		}
		if len(raw) != len(pts) {
			return nil, errors.New("clouds around: location count mismatch")
		}
		out := make([]CloudPoint, 0, len(pts))
		for i, r := range raw {
			cl, err := ParseClouds(r, pts[i][0], pts[i][1], c.Now())
			if err != nil {
				continue // a missing point stays missing
			}
			out = append(out, CloudPoint{Lat: pts[i][0], Lon: pts[i][1], Hours: cl.Hours})
		}
		if len(out) == 0 {
			// Nothing usable: an error is cached for 1 min, not an empty "ok" for 1 h.
			return nil, errors.New("clouds around: no valid points")
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]CloudPoint), nil
}

// WithCommercialKey switches to Open-Meteo's customer endpoints (paid plan)
// and sets the daily budget (0 keeps the default).
func (c *Client) WithCommercialKey(key string, dailyBudget int) *Client {
	if key == "" {
		return c
	}
	c.APIKey = key
	c.ForecastURL = "https://customer-api.open-meteo.com/v1/forecast"
	c.GeocodeURL = "https://customer-geocoding-api.open-meteo.com/v1/search"
	if dailyBudget > 0 {
		c.budget = dailyBudget
	}
	c.rate, c.burst, c.tokens = 10, 40, 40
	return c
}
