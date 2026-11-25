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

// allow takes one upstream token. Caller holds mu.
func (c *Client) allowLocked(now time.Time) bool {
	if d := now.Format("2006-01-02"); d != c.day {
		c.day, c.usedDay = d, 0
	}
	if c.usedDay >= c.budget {
		return false
	}
	if !c.last.IsZero() {
		c.tokens = math.Min(c.burst, c.tokens+now.Sub(c.last).Seconds()*c.rate)
	}
	c.last = now
	if c.tokens < 1 {
		return false
	}
	c.tokens--
	c.usedDay++
	return true
}

// get returns the cached value for key or runs fetch once (shared by all
// concurrent callers). Errors are cached briefly so a failing upstream isn't
// hammered.
func (c *Client) get(ctx context.Context, key string, ttl time.Duration, fetch func(context.Context) (any, error)) (any, error) {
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
	if !c.allowLocked(now) {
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

// ParseClouds parses an Open-Meteo forecast with timezone=auto. Times come in
// local wall time; we convert them to UTC with the returned offset.
func ParseClouds(b []byte, lat, lon int, fetched time.Time) (Clouds, error) {
	var raw struct {
		Timezone string `json:"timezone"`
		Offset   int    `json:"utc_offset_seconds"`
		Hourly   struct {
			Time  []string `json:"time"`
			Total []*int   `json:"cloud_cover"`
			Low   []*int   `json:"cloud_cover_low"`
			Mid   []*int   `json:"cloud_cover_mid"`
			High  []*int   `json:"cloud_cover_high"`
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
		t, err := time.ParseInLocation("2006-01-02T15:04", h.Time[i], time.UTC)
		if err != nil || !ok(h.Total[i]) || !ok(h.Low[i]) || !ok(h.Mid[i]) || !ok(h.High[i]) {
			continue // a gap stays a gap
		}
		out.Hours = append(out.Hours, CloudHour{
			Time: t.Add(-time.Duration(raw.Offset) * time.Second), Total: *h.Total[i], Low: *h.Low[i], Mid: *h.Mid[i], High: *h.High[i],
		})
	}
	if len(out.Hours) == 0 {
		return Clouds{}, errors.New("clouds: no valid hours")
	}
	return out, nil
}

// Clouds returns the hourly cloud forecast for a 1° cell (cached 1 h).
func (c *Client) Clouds(ctx context.Context, lat, lon int) (Clouds, error) {
	key := fmt.Sprintf("c:%d:%d", lat, lon)
	v, err := c.get(ctx, key, time.Hour, func(ctx context.Context) (any, error) {
		q := url.Values{}
		q.Set("latitude", fmt.Sprint(lat))
		q.Set("longitude", fmt.Sprint(lon))
		q.Set("hourly", "cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high")
		// forecast_hours (not forecast_days): with past_hours, Open-Meteo
		// ignores forecast_days and returns 16 days (seen 2026-11-26).
		q.Set("forecast_hours", "78")
		q.Set("past_hours", "3")
		q.Set("timezone", "auto")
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
