package push

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/json"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

func validSub(t *testing.T) Subscription {
	t.Helper()
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	return Subscription{
		Endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
		P256dh:   b64.EncodeToString(ua.PublicKey().Bytes()),
		Auth:     b64.EncodeToString(auth),
		Lat:      65, Lon: -148, Level: "possible", Label: "Fairbanks<script>",
	}
}

func TestValidate(t *testing.T) {
	ok := validSub(t)
	if err := Validate(&ok); err != nil || ok.Label != "Fairbanksscript" {
		t.Fatalf("valid rejected: %v (%q)", err, ok.Label)
	}
	bad := []func(s *Subscription){
		func(s *Subscription) { s.Endpoint = "http://fcm.googleapis.com/x" },              // not https
		func(s *Subscription) { s.Endpoint = "https://169.254.169.254/latest/meta-data" }, // SSRF
		func(s *Subscription) { s.Endpoint = "https://evil.com/fcm.googleapis.com" },
		func(s *Subscription) { s.Endpoint = "https://fcm.googleapis.com.evil.com/x" },
		func(s *Subscription) { s.Endpoint = "https://fcm.googleapis.com:8443/x" },
		func(s *Subscription) { s.P256dh = "AAAA" },
		func(s *Subscription) { s.Auth = b64.EncodeToString(make([]byte, 8)) },
		func(s *Subscription) { s.Lat = 95 },
		func(s *Subscription) { s.Level = "everything" },
	}
	for i, f := range bad {
		s := validSub(t)
		f(&s)
		if Validate(&s) == nil {
			t.Errorf("case %d accepted: %+v", i, s.Endpoint)
		}
	}
	w := validSub(t)
	w.Endpoint = "https://wns2-par02p.notify.windows.com/w/?token=x"
	if Validate(&w) != nil {
		t.Errorf("Windows push endpoint rejected")
	}
}

// fakeSend records messages. The service sends to several browsers at once,
// so appends are guarded; tests read msgs only after Evaluate has returned.
type fakeSend struct {
	mu   sync.Mutex
	msgs []Message
}

func (f *fakeSend) send(_ context.Context, _ *Subscription, payload []byte) (int, error) {
	var m Message
	json.Unmarshal(payload, &m)
	f.mu.Lock()
	f.msgs = append(f.msgs, m)
	f.mu.Unlock()
	return 201, nil
}

func newTestService(t *testing.T, prob uint8) (*Service, *fakeSend, *time.Time) {
	t.Helper()
	hub := feeds.NewHub(feeds.RegistryWith("test"))
	grid := make([]uint8, parse.OvationLons*parse.OvationLats)
	grid[parse.OvationIndex(-148, 65)] = prob
	// A winter night in Fairbanks: dark sky.
	now := time.Date(2026, 1, 15, 9, 50, 0, 0, time.UTC)
	hub.State("ovation").Set(parse.Result{Data: parse.Ovation{Grid: grid, ObservationTime: now, ForecastTime: now}, DataTime: now}, now)
	dir := t.TempDir()
	s, err := NewService(dir, hub, slog.New(slog.NewTextHandler(io.Discard, nil)), "https://aurora.example.org", "")
	if err != nil {
		t.Fatal(err)
	}
	clock := now
	s.Now = func() time.Time { return clock }
	f := &fakeSend{}
	s.send = f.send
	return s, f, &clock
}

func TestEvaluateAlertsOncePerWindowAndEscalates(t *testing.T) {
	s, f, clock := newTestService(t, 25) // 25% overhead → "possible"
	if err := s.Subscribe(validSub(t)); err != nil {
		t.Fatal(err)
	}
	if n := s.Evaluate(context.Background()); n != 1 || len(f.msgs) != 1 || f.msgs[0].Title != "Aurora possible now near Fairbanksscript" {
		t.Fatalf("first alert: n=%d %+v", n, f.msgs)
	}
	// A fresh model run 2 h later with the same conditions: no repeat.
	fresh := func(p uint8) {
		*clock = clock.Add(2 * time.Hour)
		grid := make([]uint8, parse.OvationLons*parse.OvationLats)
		grid[parse.OvationIndex(-148, 65)] = p
		s.Hub.State("ovation").Set(parse.Result{Data: parse.Ovation{Grid: grid, ObservationTime: *clock, ForecastTime: *clock}, DataTime: *clock}, *clock)
	}
	fresh(25)
	if s.Evaluate(context.Background()) != 0 {
		t.Errorf("repeated within %v", RepeatAfter)
	}
	// Escalation to "likely" (≥ 1 h after the last alert): alert again.
	fresh(60)
	if s.Evaluate(context.Background()) != 1 || f.msgs[1].Title != "Aurora likely now near Fairbanksscript" {
		t.Errorf("escalation not sent: %+v", f.msgs)
	}
}

func TestNoAlertBelowThresholdOrOnStaleModel(t *testing.T) {
	s, f, clock := newTestService(t, 8) // "low" only
	s.Subscribe(validSub(t))
	if s.Evaluate(context.Background()) != 0 || len(f.msgs) != 0 {
		t.Errorf("alerted below threshold")
	}
	s2, f2, clock2 := newTestService(t, 80)
	s2.Subscribe(validSub(t))
	*clock2 = clock2.Add(2 * time.Hour) // model now older than its 30-min stale limit
	if s2.Evaluate(context.Background()) != 0 || len(f2.msgs) != 0 {
		t.Errorf("alerted on a stale model run")
	}
	_ = clock
}

func TestGoneSubscriptionIsDeletedAndStorePersists(t *testing.T) {
	s, _, _ := newTestService(t, 80)
	sub := validSub(t)
	s.Subscribe(sub)
	s.send = func(context.Context, *Subscription, []byte) (int, error) { return 410, nil }
	s.Evaluate(context.Background())
	if s.Count() != 0 {
		t.Errorf("410 subscription kept")
	}
	// Persistence + stable VAPID key across restarts.
	s.Subscribe(sub)
	dir := filepath.Dir(s.path)
	s2, err := NewService(dir, s.Hub, s.Log, s.Site, "")
	if err != nil || s2.Count() != 1 || s2.VAPID.PublicKey() != s.VAPID.PublicKey() {
		t.Errorf("reload: count=%d err=%v keys equal=%v", s2.Count(), err, s2.VAPID.PublicKey() == s.VAPID.PublicKey())
	}
	if fi, _ := os.Stat(filepath.Join(dir, "vapid.key")); fi == nil || fi.Mode().Perm() != 0o600 {
		t.Errorf("VAPID key file must be 0600")
	}
	if s2.Unsubscribe(sub.Endpoint, nil, nil) != nil || s2.Unsubscribe(sub.Endpoint, nil, nil) != ErrUnknown {
		t.Errorf("unsubscribe")
	}
}

func TestTestNotificationRateLimit(t *testing.T) {
	s, f, _ := newTestService(t, 0)
	sub := validSub(t)
	s.Subscribe(sub)
	if err := s.Test(context.Background(), sub.Endpoint); err != nil || len(f.msgs) != 1 {
		t.Fatalf("test: %v", err)
	}
	if err := s.Test(context.Background(), sub.Endpoint); err != ErrTooSoon {
		t.Errorf("second test within a minute: %v", err)
	}
}

func TestTransientFailuresNeverDeleteSubscribers(t *testing.T) {
	s, _, clock := newTestService(t, 80)
	s.Subscribe(validSub(t))
	for _, code := range []int{503, 500, 429, 0} {
		s.send = func(context.Context, *Subscription, []byte) (int, error) { return code, errTest }
		for i := 0; i < 15; i++ { // far more than any failure limit
			*clock = clock.Add(time.Minute)
			s.Hub.State("ovation").Get() // model stays as set; freshness checked below
			s.Evaluate(context.Background())
		}
	}
	if s.Count() != 1 {
		t.Fatalf("a transient outage deleted the subscriber")
	}
}

var errTest = context.DeadlineExceeded

func TestThrottleStopsBatchAndKeepsOthersDue(t *testing.T) {
	s, _, _ := newTestService(t, 80)
	for i := 0; i < 50; i++ {
		sub := validSub(t)
		sub.Endpoint = "https://fcm.googleapis.com/fcm/send/x" + string(rune('A'+i%26)) + string(rune('a'+i/26))
		s.Subscribe(sub)
	}
	var calls int
	var mu sync.Mutex
	s.send = func(context.Context, *Subscription, []byte) (int, error) {
		mu.Lock()
		calls++
		mu.Unlock()
		return 429, nil
	}
	if n := s.Evaluate(context.Background()); n != 0 {
		t.Fatalf("sent %d under throttling", n)
	}
	if calls >= 50 {
		t.Errorf("batch not stopped after 429: %d calls", calls)
	}
	// Nobody marked as alerted: all still due next tick.
	s.mu.Lock()
	for _, sub := range s.subs {
		if !sub.LastAlert.IsZero() {
			t.Fatalf("throttled subscriber marked alerted")
		}
	}
	s.mu.Unlock()
}

func TestCorruptStoreRefusesToStart(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "push_subscriptions.json"), []byte("{not json"), 0o600)
	if _, err := NewService(dir, feeds.NewHub(feeds.RegistryWith("x")), slog.New(slog.NewTextHandler(io.Discard, nil)), "https://x", ""); err == nil {
		t.Fatalf("corrupt store accepted (would be overwritten)")
	}
}

func TestResubscribeElsewhereResetsRepeatWindow(t *testing.T) {
	s, f, _ := newTestService(t, 60)
	sub := validSub(t)
	s.Subscribe(sub)
	s.Evaluate(context.Background()) // alerted for Fairbanks
	// Same endpoint moves to a neighbouring cell that is also active.
	s.Hub.State("ovation").Get().Data.(parse.Ovation).Grid[parse.OvationIndex(-147, 65)] = 60
	sub.Lon = -147
	s.Subscribe(sub)
	if s.Evaluate(context.Background()) != 1 || len(f.msgs) != 2 {
		t.Errorf("moving alerts kept the old 6 h silence: %d msgs", len(f.msgs))
	}
}

func TestInvalidVAPIDKeysRejected(t *testing.T) {
	for _, k := range []string{b64.EncodeToString(make([]byte, 32)), b64.EncodeToString(bytes.Repeat([]byte{0xff}, 32)), "short"} {
		if _, err := loadVAPID(filepath.Join(t.TempDir(), "k"), k, "https://x"); err == nil {
			t.Errorf("key %q accepted", k)
		}
	}
	// A valid key round-trips to the same public key.
	v, _ := NewVAPID("https://x")
	d := make([]byte, 32)
	v.Key.D.FillBytes(d)
	v2, err := loadVAPID(filepath.Join(t.TempDir(), "k"), b64.EncodeToString(d), "https://x")
	if err != nil || v2.PublicKey() != v.PublicKey() {
		t.Errorf("valid key: %v", err)
	}
}

func TestKpOnlyWhenFreshAndTimestamped(t *testing.T) {
	s, f, clock := newTestService(t, 80)
	s.Subscribe(validSub(t))
	kpAt := clock.Add(-2 * time.Minute)
	s.Hub.State("kp_1m").Set(parse.Result{Data: parse.KpSeries{Points: []parse.KpPoint{{Time: kpAt, Kp: 5.33, Kind: parse.KpEstimated, BinMinutes: 1}}}, DataTime: kpAt}, *clock)
	s.Evaluate(context.Background())
	if len(f.msgs) != 1 || !strings.Contains(f.msgs[0].Body, "Kp ≈ 5.3 at "+kpAt.Format("15:04")+" UTC") {
		t.Fatalf("fresh Kp missing/untimed: %+v", f.msgs)
	}
	// Stale Kp (3 h old) must not appear.
	s2, f2, c2 := newTestService(t, 80)
	s2.Subscribe(validSub(t))
	old := c2.Add(-3 * time.Hour)
	s2.Hub.State("kp_1m").Set(parse.Result{Data: parse.KpSeries{Points: []parse.KpPoint{{Time: old, Kp: 7, Kind: parse.KpEstimated, BinMinutes: 1}}}, DataTime: old}, old)
	s2.Evaluate(context.Background())
	if len(f2.msgs) != 1 || strings.Contains(f2.msgs[0].Body, "Kp") {
		t.Errorf("stale Kp leaked into the alert: %+v", f2.msgs)
	}
}

func TestMultiplePlacesPerBrowser(t *testing.T) {
	s, f, _ := newTestService(t, 60)
	home := validSub(t) // Fairbanks 65,-148: active
	s.Subscribe(home)
	cabin := home
	cabin.Lat, cabin.Lon, cabin.Label = 64, -147, "Cabin"
	s.Hub.State("ovation").Get().Data.(parse.Ovation).Grid[parse.OvationIndex(-147, 64)] = 60
	if err := s.Subscribe(cabin); err != nil || s.Count() != 2 {
		t.Fatalf("second place: %v count %d", err, s.Count())
	}
	// Both places alert, with different tags (one doesn't replace the other).
	if n := s.Evaluate(context.Background()); n != 2 || f.msgs[0].Tag == f.msgs[1].Tag {
		t.Fatalf("sent %d tags %q %q", n, f.msgs[0].Tag, f.msgs[1].Tag)
	}
	// Limit per browser.
	for i := 0; i < 3; i++ {
		p := home
		p.Lat = 50 + i
		s.Subscribe(p)
	}
	extra := home
	extra.Lat = 40
	if err := s.Subscribe(extra); err != ErrPlaces {
		t.Errorf("6th place: %v, want ErrPlaces", err)
	}
	// Remove one place, then the browser vanishes (410): all its places go.
	la, lo := 64, -147
	if s.Unsubscribe(home.Endpoint, &la, &lo) != nil || s.Count() != 4 {
		t.Fatalf("remove one: count %d", s.Count())
	}
	s.send = func(context.Context, *Subscription, []byte) (int, error) { return 410, nil }
	s.Test(context.Background(), home.Endpoint)
	if s.Count() != 0 {
		t.Errorf("410 left %d places of a gone browser", s.Count())
	}
}
