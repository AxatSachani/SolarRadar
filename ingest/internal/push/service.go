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
}

var rank = map[string]int{"low": 1, "possible": 2, "likely": 3}

// Push services we deliver to. Anything else is refused: subscriptions name a
// URL our server will POST to, so this list is also SSRF protection.
var allowedHosts = []string{"fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com", ".notify.windows.com"}

const (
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
)

type Service struct {
	Hub    *feeds.Hub
	VAPID  *VAPID
	Client *http.Client
	Log    *slog.Logger
	Now    func() time.Time
	Site   string // e.g. https://allinoneradar.com (links in notifications)

	path string
	mu   sync.Mutex
	subs map[string]*Subscription
	send func(ctx context.Context, s *Subscription, payload []byte) (int, error)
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
	if b, err := os.ReadFile(s.path); err == nil {
		var list []*Subscription
		if json.Unmarshal(b, &list) == nil {
			for _, x := range list {
				s.subs[x.Endpoint] = x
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
	k := new(ecdsa.PrivateKey)
	k.Curve = elliptic.P256()
	k.D = new(big.Int).SetBytes(d)
	k.X, k.Y = k.Curve.ScalarBaseMult(d) //nolint:staticcheck // stdlib has no non-deprecated scalar import for ecdsa yet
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
	if old, ok := s.subs[in.Endpoint]; ok {
		in.Created, in.LastAlert, in.LastLevel, in.LastTest = old.Created, old.LastAlert, old.LastLevel, old.LastTest
	} else {
		if len(s.subs) >= MaxSubscriptions {
			return ErrFull
		}
		in.Created = s.Now()
	}
	s.subs[in.Endpoint] = &in
	return s.saveLocked()
}

func (s *Service) Unsubscribe(endpoint string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.subs[endpoint]; !ok {
		return ErrUnknown
	}
	delete(s.subs, endpoint)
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
	sub, ok := s.subs[endpoint]
	if !ok {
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
	msg := Message{Title: "SolarRadar alerts are on", Body: fmt.Sprintf("We'll tell you when aurora is %s or better%s.", cp.Level, where(cp)), URL: s.link(cp), Tag: "test"}
	b, _ := json.Marshal(msg)
	code, err := s.send(ctx, &cp, b)
	s.afterSend(cp.Endpoint, code, err, "", time.Time{})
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
	kp := ""
	if r := s.Hub.State("kp_1m").Get(); r != nil {
		if p, ok := r.Data.(parse.KpSeries).Latest(); ok {
			kp = fmt.Sprintf(" Kp ≈ %.1f.", p.Kp)
		}
	}

	type job struct {
		sub   Subscription
		msg   []byte
		level string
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
		title := map[string]string{"likely": "Aurora likely now", "possible": "Aurora possible now", "low": "Small aurora chance now"}[lv] + where(*sub)
		body := fmt.Sprintf("NOAA's model: %d%% overhead, up to %d%% toward the %s horizon. The sky is dark.%s",
			v.Overhead, v.Horizon, map[string]string{"north": "northern", "south": "southern"}[v.Hemisphere], kp)
		msg, _ := json.Marshal(Message{Title: title, Body: body, URL: s.link(*sub), Tag: "aurora"})
		jobs = append(jobs, job{*sub, msg, lv})
	}
	s.mu.Unlock()

	sent := 0
	for _, j := range jobs {
		code, err := s.send(ctx, &j.sub, j.msg)
		if s.afterSend(j.sub.Endpoint, code, err, j.level, now) {
			sent++
		}
	}
	if len(jobs) > 0 {
		s.Log.Info("push alerts", "due", len(jobs), "sent", sent)
	}
	return sent
}

// afterSend records the outcome; returns true on success. Gone subscriptions
// (404/410) are deleted at once; others after repeated failures.
func (s *Service) afterSend(endpoint string, code int, err error, level string, at time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	sub, ok := s.subs[endpoint]
	if !ok {
		return false
	}
	switch {
	case err == nil && code >= 200 && code < 300:
		sub.Failures = 0
		if level != "" {
			sub.LastAlert, sub.LastLevel = at, level
		}
		_ = s.saveLocked()
		return true
	case code == http.StatusNotFound || code == http.StatusGone:
		delete(s.subs, endpoint)
	default:
		sub.Failures++
		if sub.Failures >= 10 {
			delete(s.subs, endpoint)
		}
	}
	_ = s.saveLocked()
	return false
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
