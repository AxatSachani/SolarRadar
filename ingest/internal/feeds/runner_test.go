package feeds

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"solarradar/ingest/internal/parse"
	"solarradar/ingest/internal/store"
)

const goodKp = `[{"time_tag":"2026-11-25T12:00:00","Kp":3.33}]`

func testRunner(t *testing.T, srvURL string, now time.Time, st *store.Store) (*Runner, *State) {
	f := Feed{ID: "kp_3h", URL: srvURL, Cadence: time.Minute, StaleAfter: 9 * time.Hour, Parse: jsonParser(parse.ParseKp3h)}
	hub := NewHub([]Feed{f})
	r := NewRunner(hub, st, "SolarRadar-test", slog.New(slog.NewTextHandler(io.Discard, nil)))
	r.Now = func() time.Time { return now }
	return r, hub.State("kp_3h")
}

func TestPollConditionalRequestAndNotModified(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		calls.Add(1)
		if req.Header.Get("User-Agent") != "SolarRadar-test" {
			t.Errorf("missing User-Agent")
		}
		if req.Header.Get("If-None-Match") == `"v1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"v1"`)
		io.WriteString(w, goodKp)
	}))
	defer srv.Close()
	now := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	r, st := testRunner(t, srv.URL, now, nil)

	if _, err := r.Poll(context.Background(), st); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Poll(context.Background(), st); err != nil {
		t.Fatalf("304 should be success: %v", err)
	}
	if st.Get() == nil || st.Status(now) != Fresh {
		t.Errorf("expected fresh data after 304")
	}
}

func TestBadPayloadKeepsLastGoodAndDegradesHonestly(t *testing.T) {
	var bad atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if bad.Load() {
			io.WriteString(w, `[{"time_tag":"2026-11-25T15:00:00","Kp":`) // truncated, like the real one we captured
			return
		}
		io.WriteString(w, goodKp)
	}))
	defer srv.Close()
	now := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	r, st := testRunner(t, srv.URL, now, nil)
	if _, err := r.Poll(context.Background(), st); err != nil {
		t.Fatal(err)
	}

	bad.Store(true)
	for i := 0; i < FailuresForDown; i++ {
		if _, err := r.Poll(context.Background(), st); err == nil {
			t.Fatal("truncated payload must fail")
		}
	}
	// Last good value is still there, with its ORIGINAL timestamp.
	got := st.Get().Data.(parse.KpSeries).Points[0]
	if got.Kp != 3.33 {
		t.Fatalf("last good value lost or altered: %+v", got)
	}
	// Data is 6 h old (< 9 h): still fresh despite failures.
	if s := st.Status(now); s != Fresh {
		t.Errorf("status = %s, want fresh", s)
	}
	// 10 h later, still failing: down.
	later := now.Add(4 * time.Hour)
	if s := st.Status(later); s != Down {
		t.Errorf("status = %s, want down (old data + repeated failures)", s)
	}
}

func TestHTTPErrorHonorsRetryAfter(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Retry-After", "120")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer srv.Close()
	r, st := testRunner(t, srv.URL, time.Now(), nil)
	ra, err := r.Poll(context.Background(), st)
	if err == nil || ra != 2*time.Minute {
		t.Fatalf("ra=%v err=%v", ra, err)
	}
	if d := backoff(1, ra); d < 2*time.Minute {
		t.Errorf("backoff %v ignored Retry-After", d)
	}
	if st.Status(time.Now()) != Down {
		t.Errorf("never had data -> down")
	}
}

func TestBackoffCapped(t *testing.T) {
	for n := 1; n < 30; n++ {
		if d := backoff(n, 0); d > time.Duration(float64(backoffMax)*1.2)+time.Second {
			t.Fatalf("backoff(%d) = %v exceeds cap", n, d)
		}
	}
}

func TestPersistedRestartDoesNotLookFresher(t *testing.T) {
	dir := t.TempDir()
	st0, _ := store.New(dir)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { io.WriteString(w, goodKp) }))
	defer srv.Close()
	fetched := time.Date(2026, 11, 25, 18, 0, 0, 0, time.UTC)
	r, _ := testRunner(t, srv.URL, fetched, st0)
	if _, err := r.Poll(context.Background(), r.Hub.State("kp_3h")); err != nil {
		t.Fatal(err)
	}

	// "Restart" two days later with upstream unreachable.
	restart := fetched.Add(48 * time.Hour)
	r2, st2 := testRunner(t, "http://127.0.0.1:1", restart, st0)
	r2.LoadPersisted()
	if st2.Get() == nil {
		t.Fatal("persisted data not loaded")
	}
	h := st2.Health(restart)
	if h.Status != Stale || h.LastSuccess == nil || !h.LastSuccess.Equal(fetched) {
		t.Errorf("after restart: %+v (want stale with original fetch time)", h)
	}
}

func TestHealthExposesSourceWithoutSecrets(t *testing.T) {
	for _, f := range RegistryWith("SECRET-KEY-123") {
		h := NewHub([]Feed{f}).State(f.ID).Health(time.Now())
		if h.Source == "" || h.Cadence <= 0 {
			t.Errorf("%s: source/cadence missing", f.ID)
		}
		if strings.Contains(h.Source, "SECRET") || strings.Contains(h.Source, "api_key") {
			t.Errorf("%s: secret in public source URL: %s", f.ID, h.Source)
		}
	}
}
