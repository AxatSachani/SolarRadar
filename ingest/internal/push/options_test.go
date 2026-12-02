package push

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"solarradar/ingest/internal/aurora"
	"solarradar/ingest/internal/ondemand"
	"solarradar/ingest/internal/parse"
)

func ip(v int) *int { return &v }

func TestOptionValidation(t *testing.T) {
	s := validSub(t)
	s.QuietFrom, s.QuietTo, s.TZ = ip(23), ip(6), "America/Anchorage"
	if err := Validate(&s); err != nil || s.TZ != "America/Anchorage" {
		t.Fatalf("valid options rejected: %v %q", err, s.TZ)
	}
	for i, f := range []func(*Subscription){
		func(s *Subscription) { s.QuietFrom = ip(22) },                   // half a window
		func(s *Subscription) { s.QuietFrom, s.QuietTo = ip(24), ip(6) }, // out of range
		func(s *Subscription) { s.QuietFrom, s.QuietTo = ip(5), ip(5) },  // empty window
	} {
		x := validSub(t)
		f(&x)
		if Validate(&x) == nil {
			t.Errorf("case %d accepted", i)
		}
	}
	// A bad zone is dropped, not trusted (falls back to solar time).
	for _, tz := range []string{"Mars/Olympus", "../../etc/passwd", "America/Anchorage; rm", strings.Repeat("A", 80)} {
		x := validSub(t)
		x.TZ = tz
		if Validate(&x) != nil || x.TZ != "" {
			t.Errorf("tz %q kept as %q", tz, x.TZ)
		}
	}
}

func TestQuietHoursWrapMidnightAndUseLocalTime(t *testing.T) {
	sub := Subscription{Lon: -148, QuietFrom: ip(23), QuietTo: ip(6), TZ: "America/Anchorage"}
	at := func(h int) time.Time { return time.Date(2026, 1, 15, h, 30, 0, 0, time.UTC) } // AKST = UTC−9
	for h, want := range map[int]bool{9: true, 14: true, 15: false, 7: false, 8: true} {
		// 09:30 UTC = 00:30 local (quiet); 14:30 = 05:30 (quiet); 15:30 = 06:30 (not);
		// 07:30 = 22:30 (not); 08:30 = 23:30 (quiet)
		if got := inQuiet(sub, at(h)); got != want {
			t.Errorf("%02d:30 UTC: quiet=%v, want %v", h, got, want)
		}
	}
	// No zone: solar time from longitude (−148° → UTC−10).
	sub.TZ = ""
	if !inQuiet(sub, at(10)) || inQuiet(sub, at(17)) {
		t.Errorf("solar-time fallback wrong")
	}
	if inQuiet(Subscription{}, at(3)) {
		t.Errorf("no window must never be quiet")
	}
}

func cloudsAt(start time.Time, total ...int) ondemand.Clouds {
	c := ondemand.Clouds{Timezone: "America/Anchorage"}
	for i, v := range total {
		c.Hours = append(c.Hours, ondemand.CloudHour{Time: start.Add(time.Duration(i) * time.Hour), Total: v})
	}
	return c
}

func TestClearOnlyHoldsCloudyAlertsButNeverBlocksOnMissingForecast(t *testing.T) {
	s, f, clock := newTestService(t, 60)
	sub := validSub(t)
	sub.ClearOnly = true
	if err := s.Subscribe(sub); err != nil {
		t.Fatal(err)
	}
	hour := clock.Truncate(time.Hour)
	cloud := 90
	s.Clouds = func(context.Context, int, int) (ondemand.Clouds, error) { return cloudsAt(hour, cloud), nil }
	if n := s.Evaluate(context.Background()); n != 0 {
		t.Fatalf("sent under 90%% cloud")
	}
	cloud = 20
	if n := s.Evaluate(context.Background()); n != 1 || !strings.Contains(f.msgs[0].Body, "Cloud forecast 20% this hour") {
		t.Fatalf("clear sky alert: n=%d %+v", n, f.msgs)
	}
	// Forecast unavailable: still alerts, and says so.
	s2, f2, _ := newTestService(t, 60)
	s2.Subscribe(sub)
	s2.Clouds = func(context.Context, int, int) (ondemand.Clouds, error) { return ondemand.Clouds{}, errors.New("down") }
	if s2.Evaluate(context.Background()) != 1 || !strings.Contains(f2.msgs[0].Body, "Cloud forecast unavailable") {
		t.Fatalf("missing clouds must not block: %+v", f2.msgs)
	}
}

func TestQuietHoursSuppressRealtimeAlerts(t *testing.T) {
	s, _, _ := newTestService(t, 60) // 09:50 UTC = 00:50 AKST
	sub := validSub(t)
	sub.QuietFrom, sub.QuietTo, sub.TZ = ip(23), ip(6), "America/Anchorage"
	s.Subscribe(sub)
	if s.Evaluate(context.Background()) != 0 {
		t.Fatal("alerted inside quiet hours")
	}
}

func TestEveningHeadsUpOncePerDayWhenTonightReachesLevel(t *testing.T) {
	s, f, clock := newTestService(t, 0)
	// 17:20 AKST on 15 Jan = 02:20 UTC on 16 Jan.
	*clock = time.Date(2026, 1, 16, 2, 20, 0, 0, time.UTC)
	var pts []parse.KpPoint
	for b := time.Date(2026, 1, 15, 21, 0, 0, 0, time.UTC); b.Before(time.Date(2026, 1, 17, 12, 0, 0, 0, time.UTC)); b = b.Add(3 * time.Hour) {
		pts = append(pts, parse.KpPoint{Time: b, Kp: 6, Kind: parse.KpPredicted, BinMinutes: 180})
	}
	s.Hub.State("kp_forecast").Set(parse.Result{Data: parse.KpSeries{Points: pts}, DataTime: *clock}, *clock)
	s.Clouds = func(context.Context, int, int) (ondemand.Clouds, error) {
		return cloudsAt(clock.Truncate(time.Hour), 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30), nil
	}
	sub := validSub(t)
	sub.Evening, sub.TZ = true, "America/Anchorage"
	s.Subscribe(sub)
	if n := s.EvaluateEvening(context.Background()); n != 1 {
		t.Fatalf("heads-up not sent: %d", n)
	}
	m := f.msgs[0]
	if !strings.HasPrefix(m.Title, "Tonight's aurora outlook") || !strings.Contains(m.Body, "NOAA forecasts Kp 6.0") || !strings.Contains(m.Body, "Clouds ~30%") {
		t.Fatalf("message: %+v", m)
	}
	// Same evening again: nothing.
	*clock = clock.Add(20 * time.Minute)
	if s.EvaluateEvening(context.Background()) != 0 {
		t.Fatal("sent twice in one evening")
	}
	// Outside the evening hour nothing goes out.
	s2, _, c2 := newTestService(t, 0)
	*c2 = time.Date(2026, 1, 16, 5, 0, 0, 0, time.UTC) // 20:00 local
	s2.Hub.State("kp_forecast").Set(parse.Result{Data: parse.KpSeries{Points: pts}, DataTime: *c2}, *c2)
	s2.Subscribe(sub)
	if s2.EvaluateEvening(context.Background()) != 0 {
		t.Fatal("sent outside the evening hour")
	}
}

func TestEveningMessageRespectsLevel(t *testing.T) {
	start := time.Date(2026, 1, 16, 4, 0, 0, 0, time.UTC)
	end := start.Add(10 * time.Hour)
	n := &aurora.Night{DarkStart: &start, DarkEnd: &end, Level: aurora.OutPossible,
		Best: &aurora.OutlookBin{Start: start, End: start.Add(3 * time.Hour), Kp: 4.3, Level: aurora.OutPossible}}
	o := aurora.Outlook{KpNeeded: 4}
	if title, _ := eveningMessage(Subscription{Level: "likely"}, o, n, nil, time.UTC); title != "" {
		t.Errorf("possible night alerted a likely-only subscriber")
	}
	title, body := eveningMessage(Subscription{Level: "possible", Label: "Home"}, o, n, nil, time.UTC)
	if title != "Tonight's aurora outlook near Home" || !strings.Contains(body, "04:00–07:00 local") || !strings.Contains(body, "Cloud forecast unavailable") {
		t.Errorf("message: %q / %q", title, body)
	}
	if title, _ := eveningMessage(Subscription{Level: "low"}, o, nil, nil, time.UTC); title != "" {
		t.Errorf("no night must send nothing")
	}
}
