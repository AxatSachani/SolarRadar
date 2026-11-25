package push

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"solarradar/ingest/internal/parse"
)

func TestParseWatchFromRealAlert(t *testing.T) {
	b, _ := os.ReadFile("../parse/testdata/alerts.json")
	r, err := parse.ParseAlerts(b)
	if err != nil {
		t.Fatal(err)
	}
	a := r.Data.(parse.Alerts).Items[0] // WATCH G1, Nov 26 G1, Nov 27 G1
	w, ok := ParseWatch(a)
	if !ok || w.G != 1 || w.Peak != "Nov 26" || w.Key == "" {
		t.Fatalf("watch = %+v ok=%v", w, ok)
	}
	if _, ok := ParseWatch(r.Data.(parse.Alerts).Items[3]); ok {
		t.Errorf("a K-index ALERT is not a storm watch")
	}
}

func TestWatchTargetsAndSendsOnce(t *testing.T) {
	s, f, clock := newTestService(t, 0)
	b, _ := os.ReadFile("../parse/testdata/alerts.json")
	r, _ := parse.ParseAlerts(b)
	issued := r.Data.(parse.Alerts).Items[0].Issued
	*clock = issued.Add(2 * time.Hour)
	s.Hub.State("alerts").Set(r, *clock)

	fair := validSub(t) // Fairbanks (65,-148): Kp needed ≈ 0 → G1 reaches it
	s.Subscribe(fair)
	far := validSub(t)
	far.Endpoint = "https://fcm.googleapis.com/fcm/send/london"
	far.Lat, far.Lon = 52, 0 // London needs ≈ Kp 6.3 → a G1 (Kp 5) watch doesn't qualify
	s.Subscribe(far)

	if n := s.EvaluateWatches(context.Background()); n != 1 || len(f.msgs) != 1 || f.msgs[0].Title != "NOAA storm watch: G1 (minor) for Nov 26" {
		t.Fatalf("sent %d: %+v", n, f.msgs)
	}
	// The older watch (Nov 24, superseded) is never sent, now or later.
	if s.EvaluateWatches(context.Background()) != 0 {
		t.Errorf("watch sent twice, or a superseded watch was sent")
	}
	// Old watches (> 24 h) are never sent.
	s2, f2, c2 := newTestService(t, 0)
	*c2 = issued.Add(30 * time.Hour)
	s2.Hub.State("alerts").Set(r, *c2)
	s2.Subscribe(validSub(t))
	if s2.EvaluateWatches(context.Background()) != 0 || len(f2.msgs) != 0 {
		t.Errorf("stale watch sent")
	}
}

func TestWatchOncePerBrowser(t *testing.T) {
	s, f, clock := newTestService(t, 0)
	b, _ := os.ReadFile("../parse/testdata/alerts.json")
	r, _ := parse.ParseAlerts(b)
	*clock = r.Data.(parse.Alerts).Items[0].Issued.Add(time.Hour)
	s.Hub.State("alerts").Set(r, *clock)
	a := validSub(t)
	s.Subscribe(a)
	a2 := a
	a2.Lat, a2.Lon = 66, -150 // second qualifying place, same browser
	s.Subscribe(a2)
	if n := s.EvaluateWatches(context.Background()); n != 1 || len(f.msgs) != 1 {
		t.Errorf("watch sent %d times to one browser", len(f.msgs))
	}
}

func TestWatchRetriedAfterThrottleWithoutDuplicates(t *testing.T) {
	s, _, clock := newTestService(t, 0)
	b, _ := os.ReadFile("../parse/testdata/alerts.json")
	r, _ := parse.ParseAlerts(b)
	*clock = r.Data.(parse.Alerts).Items[0].Issued.Add(time.Hour)
	s.Hub.State("alerts").Set(r, *clock)
	for i := 0; i < 40; i++ {
		sub := validSub(t)
		sub.Endpoint = "https://fcm.googleapis.com/fcm/send/w" + string(rune('A'+i%26)) + string(rune('a'+i/26))
		s.Subscribe(sub)
	}
	var mu sync.Mutex
	got := map[string]int{}
	calls := 0
	s.send = func(_ context.Context, sub *Subscription, _ []byte) (int, error) {
		mu.Lock()
		defer mu.Unlock()
		calls++
		if calls == 10 { // throttled mid-batch
			return 429, nil
		}
		got[sub.Endpoint]++
		return 201, nil
	}
	s.EvaluateWatches(context.Background())
	first := len(got)
	if first >= 40 {
		t.Fatalf("throttle didn't stop the batch")
	}
	s.EvaluateWatches(context.Background()) // retry: the rest, no repeats
	s.EvaluateWatches(context.Background()) // closed: nothing more
	if len(got) != 40 {
		t.Errorf("only %d of 40 browsers ever notified", len(got))
	}
	for ep, n := range got {
		if n != 1 {
			t.Errorf("%s notified %d times", ep, n)
		}
	}
}
