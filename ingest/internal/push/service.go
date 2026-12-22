package push

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"

	"solarradar/ingest/internal/aurora"
	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/ondemand"
	"solarradar/ingest/internal/parse"
)

// Subscription is everything we store about a subscriber (§9: the minimum).
type Subscription struct {
	Endpoint  string    `json:"endpoint"`
	P256dh    string    `json:"p256dh"`
	Auth      string    `json:"auth"`
	Lat       int       `json:"lat"` // whole degrees only (D-006)
	Lon       int       `json:"lon"`
	Level     string    `json:"level"` // minimum verdict level to alert on
	Label     string    `json:"label,omitempty"`
	Created   time.Time `json:"created"`
	LastAlert time.Time `json:"lastAlert,omitempty"`
	LastLevel string    `json:"lastLevel,omitempty"`
	Failures  int       `json:"failures,omitempty"`
	LastTest  time.Time `json:"lastTest,omitempty"`

	// Optional conditions (D-043). Zero values keep the original behaviour.
	ClearOnly   bool   `json:"clearOnly,omitempty"`   // only when the cloud forecast for the hour is ≤ ClearMax %
	QuietFrom   *int   `json:"quietFrom,omitempty"`   // local hour 0–23: no alerts from here…
	QuietTo     *int   `json:"quietTo,omitempty"`     // …until here (may wrap midnight)
	Evening     bool   `json:"evening,omitempty"`     // ~17:00 local heads-up when tonight reaches Level
	TZ          string `json:"tz,omitempty"`          // IANA zone of the place, for the two above
	LastEvening string `json:"lastEvening,omitempty"` // local date of the last heads-up sent
}

var rank = map[string]int{"low": 1, "possible": 2, "likely": 3}

// Push services we deliver to. Anything else is refused: subscriptions name a
// URL our server will POST to, so this list is also SSRF protection.
var allowedHosts = []string{"fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com", ".notify.windows.com"}

const (
	MaxPlaces        = 5 // alert places per browser (home, cabin, trip…)
	MaxSubscriptions = 200_000
	RepeatAfter      = 6 * time.Hour
	EscalateAfter    = time.Hour
	tick             = 5 * time.Minute
)

var (
	ErrInvalid = errors.New("invalid subscription")
	ErrFull    = errors.New("subscription limit reached")
	ErrUnknown = errors.New("unknown subscription")
	ErrTooSoon = errors.New("test sent recently")
	ErrPlaces  = errors.New("too many places for this browser")
)

// subKey: one subscription per browser endpoint AND place.
func subKey(endpoint string, lat, lon int) string { return fmt.Sprintf("%s|%d|%d", endpoint, lat, lon) }

func (s *Service) deleteEndpointLocked(endpoint string) int {
	n := 0
	for k, x := range s.subs {
		if x.Endpoint == endpoint {
			delete(s.subs, k)
			n++
		}
	}
	return n
}

type Service struct {
	Hub    *feeds.Hub
	VAPID  *VAPID
	Client *http.Client
	Log    *slog.Logger
	Now    func() time.Time
	Site   string // e.g. https://aurora.example.org (links in notifications)

	path  string
	mu    sync.Mutex
	subs  map[string]*Subscription
	dirty bool // delivery bookkeeping changed; flushed once per batch
	// watchDone: per storm watch, endpoints already notified while a batch
	// was incomplete (throttled / timed out), so the retry skips them.
	watchDone map[string]map[string]bool
	send      func(ctx context.Context, s *Subscription, payload []byte) (int, error)
	// Clouds (optional) returns the hourly cloud forecast for a 1° cell; used
	// only for clear-sky-only alerts and the evening heads-up.
	Clouds func(ctx context.Context, lat, lon int) (ondemand.Clouds, error)
}

// NewService loads (or creates) the VAPID key and subscriptions under dir.
// VAPID_PRIVATE_KEY (base64url scalar) overrides the stored key.
func NewService(dir string, hub *feeds.Hub, log *slog.Logger, site, envKey string) (*Service, error) {
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	v, err := loadVAPID(filepath.Join(dir, "vapid.key"), envKey, site)
	if err != nil {
		return nil, err
	}
	s := &Service{Hub: hub, VAPID: v, Client: &http.Client{Timeout: 15 * time.Second}, Log: log,
		Now: func() time.Time { return time.Now().UTC() }, Site: site,
		path: filepath.Join(dir, "push_subscriptions.json"), subs: map[string]*Subscription{}}
	s.send = s.deliver
	b, err := os.ReadFile(s.path)
	switch {
	case errors.Is(err, os.ErrNotExist):
	case err != nil:
		// Refuse to start rather than overwrite a store we couldn't read.
		return nil, fmt.Errorf("push: reading subscriptions: %w", err)
	default:
		var list []*Subscription
		if err := json.Unmarshal(b, &list); err != nil {
			return nil, fmt.Errorf("push: subscriptions file is corrupt (%w); refusing to start so it isn't overwritten", err)
		}
		for _, x := range list {
			if x != nil && x.Endpoint != "" {
				s.subs[subKey(x.Endpoint, x.Lat, x.Lon)] = x
			}
		}
	}
	return s, nil
}

func loadVAPID(path, envKey, site string) (*VAPID, error) {
	raw := strings.TrimSpace(envKey)
	if raw == "" {
		if b, err := os.ReadFile(path); err == nil {
			raw = strings.TrimSpace(string(b))
		}
	}
	if raw == "" {
		v, err := NewVAPID(site)
		if err != nil {
			return nil, err
		}
		d := make([]byte, 32)
		v.Key.D.FillBytes(d)
		if err := os.WriteFile(path, []byte(b64.EncodeToString(d)), 0o600); err != nil {
			return nil, err
		}
		return v, nil
	}
	d, err := b64.DecodeString(raw)
	if err != nil || len(d) != 32 {
		return nil, errors.New("push: VAPID key must be a base64url 32-byte scalar")
	}
	// ecdh validates the scalar (non-zero, below the curve order): a bad key
	// fails at startup instead of making every push service reject us.
	ek, err := ecdh.P256().NewPrivateKey(d)
	if err != nil {
		return nil, fmt.Errorf("push: invalid VAPID key: %w", err)
	}
	pub := ek.PublicKey().Bytes() // 0x04 || X || Y
	k := &ecdsa.PrivateKey{
		PublicKey: ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(pub[1:33]), Y: new(big.Int).SetBytes(pub[33:])},
		D:         new(big.Int).SetBytes(d),
	}
	return &VAPID{Key: k, Subject: site}, nil
}

// Validate checks and normalizes an incoming subscription.
func Validate(s *Subscription) error {
	u, err := url.Parse(s.Endpoint)
	if err != nil || u.Scheme != "https" || len(s.Endpoint) > 1024 || u.User != nil || u.Port() != "" {
		return ErrInvalid
	}
	host := strings.ToLower(u.Hostname())
	ok := false
	for _, h := range allowedHosts {
		if host == h || (strings.HasPrefix(h, ".") && strings.HasSuffix(host, h)) {
			ok = true
		}
	}
	if !ok {
		return ErrInvalid
	}
	pk, err := b64.DecodeString(strings.TrimRight(s.P256dh, "="))
	if err != nil || len(pk) != 65 || pk[0] != 4 {
		return ErrInvalid
	}
	if _, err := ecdh.P256().NewPublicKey(pk); err != nil {
		return ErrInvalid
	}
	au, err := b64.DecodeString(strings.TrimRight(s.Auth, "="))
	if err != nil || len(au) != 16 {
		return ErrInvalid
	}
	if s.Lat < -90 || s.Lat > 90 || s.Lon < -180 || s.Lon > 180 || rank[s.Level] == 0 {
		return ErrInvalid
	}
	s.Label = cleanLabel(s.Label)
	if (s.QuietFrom == nil) != (s.QuietTo == nil) {
		return ErrInvalid
	}
	if s.QuietFrom != nil && (*s.QuietFrom < 0 || *s.QuietFrom > 23 || *s.QuietTo < 0 || *s.QuietTo > 23 || *s.QuietFrom == *s.QuietTo) {
		return ErrInvalid
	}
	s.TZ = cleanTZ(s.TZ)
	s.LastEvening = ""
	return nil
}

func cleanLabel(l string) string {
	var b strings.Builder
	for _, r := range l {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune(" ,.-'()°", r) {
			b.WriteRune(r)
		}
		if b.Len() >= 60 {
			break
		}
	}
	return strings.TrimSpace(b.String())
}

func (s *Service) Subscribe(in Subscription) error {
	if err := Validate(&in); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	key := subKey(in.Endpoint, in.Lat, in.Lon)
	places := 0
	for _, x := range s.subs {
		if x.Endpoint == in.Endpoint {
			places++
			// Browsers may rotate keys: keep every place of this endpoint current.
			x.P256dh, x.Auth = in.P256dh, in.Auth
		}
	}
	if old, ok := s.subs[key]; ok {
		in.Created, in.LastTest, in.LastEvening = old.Created, old.LastTest, old.LastEvening
		// Same threshold: keep the repeat window; a new level starts fresh.
		if old.Level == in.Level {
			in.LastAlert, in.LastLevel = old.LastAlert, old.LastLevel
		}
	} else {
		if places >= MaxPlaces {
			return ErrPlaces
		}
		if len(s.subs) >= MaxSubscriptions {
			return ErrFull
		}
		in.Created = s.Now()
	}
	s.subs[key] = &in
	return s.saveLocked()
}

// Unsubscribe removes one place (lat/lon given) or every place of a browser.
func (s *Service) Unsubscribe(endpoint string, lat, lon *int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	if lat != nil && lon != nil {
		if _, ok := s.subs[subKey(endpoint, *lat, *lon)]; ok {
			delete(s.subs, subKey(endpoint, *lat, *lon))
			n = 1
		}
	} else {
		n = s.deleteEndpointLocked(endpoint)
	}
	if n == 0 {
		return ErrUnknown
	}
	return s.saveLocked()
}

func (s *Service) Count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.subs)
}

func (s *Service) saveLocked() error {
	list := make([]*Subscription, 0, len(s.subs))
	for _, x := range s.subs {
		list = append(list, x)
	}
	b, _ := json.Marshal(list)
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// flush writes the store once if delivery bookkeeping changed.
func (s *Service) flush() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.dirty {
		_ = s.saveLocked()
		s.dirty = false
	}
}

// Message is the notification payload the service worker displays.
type Message struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
}

// Test sends a confirmation notification (at most once a minute per subscription).
func (s *Service) Test(ctx context.Context, endpoint string) error {
	s.mu.Lock()
	var sub *Subscription
	places := 0
	for _, x := range s.subs {
		if x.Endpoint == endpoint {
			places++
			if sub == nil || x.Created.Before(sub.Created) {
				sub = x
			}
		}
	}
	if sub == nil {
		s.mu.Unlock()
		return ErrUnknown
	}
	if s.Now().Sub(sub.LastTest) < time.Minute {
		s.mu.Unlock()
		return ErrTooSoon
	}
	sub.LastTest = s.Now()
	cp := *sub
	s.mu.Unlock()
	body := fmt.Sprintf("We'll tell you when aurora is %s or better%s.", cp.Level, where(cp))
	if places > 1 {
		body = fmt.Sprintf("Alerts are on for %d places on this device.", places)
	}
	msg := Message{Title: "SolarRadar alerts are on", Body: body, URL: s.link(cp), Tag: "test"}
	b, _ := json.Marshal(msg)
	code, err := s.send(ctx, &cp, b)
	s.afterSend(subKey(cp.Endpoint, cp.Lat, cp.Lon), code, err, "", time.Time{})
	s.flush()
	return err
}

func where(sub Subscription) string {
	if sub.Label != "" {
		return " near " + sub.Label
	}
	return fmt.Sprintf(" near %d°, %d°", sub.Lat, sub.Lon)
}

func (s *Service) link(sub Subscription) string {
	return fmt.Sprintf("%s/?lat=%d&lon=%d", s.Site, sub.Lat, sub.Lon)
}

// Run evaluates every subscription every 5 minutes until ctx ends.
func (s *Service) Run(ctx context.Context) {
	t := time.NewTicker(tick)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Evaluate(ctx)
			s.EvaluateWatches(ctx)
			s.EvaluateEvening(ctx)
		}
	}
}

// Evaluate checks all subscribers against the current OVATION verdict and
// sends what's due. Never alerts on stale or missing model data.
func (s *Service) Evaluate(ctx context.Context) int {
	st := s.Hub.State("ovation")
	now := s.Now()
	if st == nil || st.Health(now).Status != feeds.Fresh {
		return 0
	}
	res := st.Get()
	if res == nil {
		return 0
	}
	o := res.Data.(parse.Ovation)
	// Kp only if its feed is fresh, and always with its own time (§2.1, §2.3).
	kp := ""
	if st := s.Hub.State("kp_1m"); st != nil && st.Health(now).Status == feeds.Fresh {
		if r := st.Get(); r != nil {
			if p, ok := r.Data.(parse.KpSeries).Latest(); ok {
				kp = fmt.Sprintf(" Kp ≈ %.1f at %s UTC.", p.Kp, p.Time.Format("15:04"))
			}
		}
	}

	type job struct {
		sub         Subscription
		title, body string
		level       string
	}
	var jobs []job
	cache := map[[2]int]aurora.Verdict{}
	s.mu.Lock()
	for _, sub := range s.subs {
		key := [2]int{sub.Lat, sub.Lon}
		v, ok := cache[key]
		if !ok {
			v = aurora.Evaluate(o, sub.Lat, sub.Lon, now)
			cache[key] = v
		}
		lv := string(v.Level)
		r := rank[lv]
		if r == 0 || r < rank[sub.Level] {
			continue
		}
		since := now.Sub(sub.LastAlert)
		escalated := r > rank[sub.LastLevel] && since >= EscalateAfter
		if since < RepeatAfter && !escalated {
			continue
		}
		if inQuiet(*sub, now) {
			continue
		}
		title := map[string]string{"likely": "Aurora likely now", "possible": "Aurora possible now", "low": "Small aurora chance now"}[lv] + where(*sub)
		body := fmt.Sprintf("NOAA's model: %d%% overhead, up to %d%% toward the %s horizon. The sky is dark.%s",
			v.Overhead, v.Horizon, map[string]string{"north": "northern", "south": "southern"}[v.Hemisphere], kp)
		jobs = append(jobs, job{*sub, title, body, lv})
	}
	s.mu.Unlock()

	// Clear-sky-only places: the cloud forecast for this hour decides (one
	// cached request per 1° cell). Unknown clouds never block an alert; the
	// message says the forecast was unavailable instead.
	clouds := map[[2]int]*int{}
	batch := make([]delivery, 0, len(jobs))
	for _, j := range jobs {
		if j.sub.ClearOnly {
			key := [2]int{j.sub.Lat, j.sub.Lon}
			c, seen := clouds[key]
			if !seen {
				c = s.cloudAt(ctx, j.sub.Lat, j.sub.Lon, now)
				clouds[key] = c
			}
			switch {
			case c == nil:
				j.body += " Cloud forecast unavailable."
			case *c > ClearMax:
				continue // cloudy: stays due, re-checked next tick
			default:
				j.body += fmt.Sprintf(" Cloud forecast %d%% this hour.", *c)
			}
		}
		// Per-place tag: an alert for the cabin doesn't replace one for home.
		msg, _ := json.Marshal(Message{Title: j.title, Body: j.body, URL: s.link(j.sub), Tag: fmt.Sprintf("aurora-%d-%d", j.sub.Lat, j.sub.Lon)})
		batch = append(batch, delivery{sub: j.sub, msg: msg, level: j.level})
	}
	sent := s.sendAll(ctx, batch, now)
	if len(jobs) > 0 {
		s.Log.Info("push alerts", "due", len(jobs), "sent", sent, "held_cloudy", len(jobs)-len(batch))
	}
	return sent
}

type delivery struct {
	sub   Subscription
	msg   []byte
	level string
	done  func() // optional: called after a successful delivery
}

const (
	sendWorkers  = 32
	batchTimeout = 4 * time.Minute // well inside the 5-min tick and the 1-h TTL
)

// sendAll delivers concurrently with a bounded pool and an overall deadline.
// A 429 from a push service stops the rest of the batch (they stay due and are
// retried next tick: backoff, CLAUDE.md §2.5). The store is written once.
func (s *Service) sendAll(ctx context.Context, batch []delivery, at time.Time) int {
	n, _ := s.sendAllComplete(ctx, batch, at)
	return n
}

// sendAllComplete also reports whether every delivery was attempted to the
// end (false after a 429 stop or the batch deadline).
func (s *Service) sendAllComplete(ctx context.Context, batch []delivery, at time.Time) (int, bool) {
	ctx, cancel := context.WithTimeout(ctx, batchTimeout)
	defer cancel()
	jobs := make(chan delivery)
	var wg sync.WaitGroup
	var mu sync.Mutex
	sent := 0
	for w := 0; w < sendWorkers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for d := range jobs {
				code, err := s.send(ctx, &d.sub, d.msg)
				ok, throttled := s.afterSend(subKey(d.sub.Endpoint, d.sub.Lat, d.sub.Lon), code, err, d.level, at)
				if ok {
					mu.Lock()
					sent++
					mu.Unlock()
					if d.done != nil {
						d.done()
					}
				}
				if throttled {
					cancel()
				}
			}
		}()
	}
feed:
	for _, d := range batch {
		select {
		case jobs <- d:
		case <-ctx.Done():
			break feed
		}
	}
	close(jobs)
	wg.Wait()
	complete := ctx.Err() == nil
	s.flush()
	return sent, complete
}

// Places lists a browser's alert places (the endpoint URL is a secret only
// that browser holds, so it doubles as the credential). Lets a browser that
// lost its local list see and remove what the server still has.
// PlaceInfo is the public view of one alert place (no keys, no endpoint).
type PlaceInfo struct {
	Lat       int    `json:"lat"`
	Lon       int    `json:"lon"`
	Level     string `json:"level"`
	Label     string `json:"label"`
	ClearOnly bool   `json:"clearOnly"`
	QuietFrom *int   `json:"quietFrom"`
	QuietTo   *int   `json:"quietTo"`
	Evening   bool   `json:"evening"`
}

func (s *Service) Places(endpoint string) []PlaceInfo {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []PlaceInfo{}
	for _, x := range s.subs {
		if x.Endpoint == endpoint {
			out = append(out, PlaceInfo{Lat: x.Lat, Lon: x.Lon, Level: x.Level, Label: x.Label, ClearOnly: x.ClearOnly, QuietFrom: x.QuietFrom, QuietTo: x.QuietTo, Evening: x.Evening})
		}
	}
	return out
}

// afterSend records one delivery outcome (in memory; flushed per batch).
// ok: delivered. throttled: the push service asked us to slow down (429).
//   - 404/410: the subscription is gone → delete now.
//   - 400/403/413: our request was rejected → count; delete after 3.
//   - 429, 5xx, network or context errors: transient → never counted, so an
//     outage on either side can't wipe subscribers; they stay due.
func (s *Service) afterSend(key string, code int, err error, level string, at time.Time) (ok, throttled bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sub, exists := s.subs[key]
	if !exists {
		return false, code == http.StatusTooManyRequests
	}
	switch {
	case err == nil && code >= 200 && code < 300:
		sub.Failures = 0
		if level != "" {
			sub.LastAlert, sub.LastLevel = at, level
		}
		s.dirty = true
		return true, false
	case code == http.StatusNotFound || code == http.StatusGone:
		s.deleteEndpointLocked(sub.Endpoint) // the browser is gone: all its places
		s.dirty = true
	case code == http.StatusBadRequest || code == http.StatusForbidden || code == http.StatusRequestEntityTooLarge:
		sub.Failures++
		if sub.Failures >= 3 {
			delete(s.subs, key)
		}
		s.dirty = true
	case code == http.StatusTooManyRequests:
		return false, true
	}
	return false, false
}

func (s *Service) deliver(ctx context.Context, sub *Subscription, payload []byte) (int, error) {
	pk, _ := b64.DecodeString(strings.TrimRight(sub.P256dh, "="))
	au, _ := b64.DecodeString(strings.TrimRight(sub.Auth, "="))
	body, err := Encrypt(payload, pk, au, nil, nil)
	if err != nil {
		return 0, err
	}
	u, _ := url.Parse(sub.Endpoint)
	auth, err := s.VAPID.Header(u.Scheme+"://"+u.Host, s.Now())
	if err != nil {
		return 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", "3600") // an aurora alert is useless after an hour
	req.Header.Set("Urgency", "high")
	req.Header.Set("Authorization", auth)
	resp, err := s.Client.Do(req)
	if err != nil {
		return 0, errors.New("push service unreachable")
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<14))
	if resp.StatusCode >= 300 {
		return resp.StatusCode, fmt.Errorf("push service HTTP %d", resp.StatusCode)
	}
	return resp.StatusCode, nil
}
