package push

// Smarter alerts (D-043): optional per-place conditions on top of the
// threshold — clear skies only, quiet hours, and an evening heads-up. All of
// them read real forecasts (Open-Meteo clouds, NOAA's Kp forecast through the
// same outlook the site shows); a missing forecast never invents a "clear"
// or a "good night".

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"

	"solarradar/ingest/internal/aurora"
	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/ondemand"
	"solarradar/ingest/internal/parse"
)

const (
	// ClearMax: total cloud cover (%) at or below which a sky counts as
	// clear enough for a clear-sky-only alert.
	ClearMax = 50
	// EveningHour: local hour in which the evening heads-up goes out.
	EveningHour = 17
)

var tzRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_+\-]*(/[A-Za-z0-9_+\-]+){0,2}$`)

// cleanTZ keeps a zone name only if it is a well-formed IANA name we can load.
func cleanTZ(tz string) string {
	tz = strings.TrimSpace(tz)
	if tz == "" || len(tz) > 64 || !tzRe.MatchString(tz) {
		return ""
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return ""
	}
	return tz
}

// location is the place's zone; without one, local solar time from the
// longitude (good to within about an hour, which is all quiet hours need).
func location(sub Subscription) *time.Location {
	if sub.TZ != "" {
		if l, err := time.LoadLocation(sub.TZ); err == nil {
			return l
		}
	}
	off := int(math.Round(float64(sub.Lon)/15)) * 3600
	return time.FixedZone(fmt.Sprintf("solar%+d", off/3600), off)
}

// inQuiet: is local time at the place inside the quiet window [from, to)?
func inQuiet(sub Subscription, t time.Time) bool {
	if sub.QuietFrom == nil || sub.QuietTo == nil {
		return false
	}
	h := t.In(location(sub)).Hour()
	from, to := *sub.QuietFrom, *sub.QuietTo
	if from < to {
		return h >= from && h < to
	}
	return h >= from || h < to // wraps midnight, e.g. 23 → 6
}

// cloudHour: forecast total cloud (%) for the hour containing t, or nil.
func cloudHour(c ondemand.Clouds, t time.Time) *int {
	for _, h := range c.Hours {
		if !t.Before(h.Time) && t.Before(h.Time.Add(time.Hour)) {
			v := h.Total
			return &v
		}
	}
	return nil
}

// cloudMean: mean forecast cloud between from and to, nil when no hours fall in range.
func cloudMean(c ondemand.Clouds, from, to time.Time) *int {
	sum, n := 0, 0
	for _, h := range c.Hours {
		if !h.Time.Before(from.Truncate(time.Hour)) && h.Time.Before(to) {
			sum += h.Total
			n++
		}
	}
	if n == 0 {
		return nil
	}
	v := int(math.Round(float64(sum) / float64(n)))
	return &v
}

func (s *Service) clouds(ctx context.Context, lat, lon int) (ondemand.Clouds, bool) {
	if s.Clouds == nil {
		return ondemand.Clouds{}, false
	}
	cctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	c, err := s.Clouds(cctx, lat, lon)
	return c, err == nil
}

func (s *Service) cloudAt(ctx context.Context, lat, lon int, t time.Time) *int {
	c, ok := s.clouds(ctx, lat, lon)
	if !ok {
		return nil
	}
	return cloudHour(c, t)
}

var outRank = map[aurora.OutlookLevel]int{aurora.OutCamera: 1, aurora.OutPossible: 2, aurora.OutGood: 3}

// tonight: the first night of the outlook whose darkness hasn't ended.
func tonight(o aurora.Outlook, now time.Time) *aurora.Night {
	for i := range o.Nights {
		n := &o.Nights[i]
		if n.DarkStart != nil && n.DarkEnd != nil && n.DarkEnd.After(now) {
			return n
		}
	}
	return nil
}

// eveningMessage builds the heads-up text, or "" when tonight doesn't reach
// the subscriber's level. cloud may be nil (forecast unavailable).
func eveningMessage(sub Subscription, o aurora.Outlook, n *aurora.Night, cloud *int, loc *time.Location) (title, body string) {
	if n == nil || n.NoDarkness || n.Best == nil || outRank[n.Level] < rank[sub.Level] {
		return "", ""
	}
	word := map[aurora.OutlookLevel]string{aurora.OutGood: "Good chance", aurora.OutPossible: "Possible", aurora.OutCamera: "Camera chance"}[n.Level]
	b := n.Best
	body = fmt.Sprintf("%s of aurora tonight. NOAA forecasts Kp %.1f %s–%s local; this place needs about Kp %.1f.",
		word, b.Kp, b.Start.In(loc).Format("15:04"), b.End.In(loc).Format("15:04"), o.KpNeeded)
	if cloud != nil {
		body += fmt.Sprintf(" Clouds ~%d%% while dark.", *cloud)
	} else {
		body += " Cloud forecast unavailable."
	}
	if n.MoonIllum >= 0.5 && n.MoonUpHours > 0 {
		body += fmt.Sprintf(" Moon %d%% lit.", int(math.Round(n.MoonIllum*100)))
	}
	return "Tonight's aurora outlook" + where(sub), body
}

// EvaluateEvening sends the once-a-day heads-up to places that asked for it,
// during EveningHour local time, if tonight reaches their level (and, for
// clear-sky-only places, the night isn't forecast cloudy).
func (s *Service) EvaluateEvening(ctx context.Context) int {
	now := s.Now()
	st := s.Hub.State("kp_forecast")
	if st == nil || st.Health(now).Status != feeds.Fresh {
		return 0
	}
	res := st.Get()
	if res == nil {
		return 0
	}
	points := res.Data.(parse.KpSeries).Points

	type cand struct {
		sub  Subscription
		date string
		loc  *time.Location
	}
	var cands []cand
	s.mu.Lock()
	for _, sub := range s.subs {
		if !sub.Evening {
			continue
		}
		loc := location(*sub)
		lt := now.In(loc)
		date := lt.Format("2006-01-02")
		if lt.Hour() != EveningHour || sub.LastEvening == date || inQuiet(*sub, now) {
			continue
		}
		cands = append(cands, cand{*sub, date, loc})
	}
	s.mu.Unlock()

	outlooks := map[[2]int]aurora.Outlook{}
	clouds := map[[2]int]*ondemand.Clouds{}
	var batch []delivery
	for _, c := range cands {
		key := [2]int{c.sub.Lat, c.sub.Lon}
		o, ok := outlooks[key]
		if !ok {
			o = aurora.BuildOutlook(points, c.sub.Lat, c.sub.Lon, now)
			outlooks[key] = o
		}
		n := tonight(o, now)
		if n == nil {
			continue
		}
		cl, seen := clouds[key]
		if !seen {
			if v, ok := s.clouds(ctx, c.sub.Lat, c.sub.Lon); ok {
				cl = &v
			}
			clouds[key] = cl
		}
		var mean *int
		if cl != nil {
			mean = cloudMean(*cl, *n.DarkStart, *n.DarkEnd)
		}
		if c.sub.ClearOnly && mean != nil && *mean > ClearMax {
			continue
		}
		title, body := eveningMessage(c.sub, o, n, mean, c.loc)
		if title == "" {
			continue
		}
		msg, _ := json.Marshal(Message{Title: title, Body: body, URL: s.link(c.sub), Tag: fmt.Sprintf("evening-%d-%d", c.sub.Lat, c.sub.Lon)})
		k, date := subKey(c.sub.Endpoint, c.sub.Lat, c.sub.Lon), c.date
		batch = append(batch, delivery{sub: c.sub, msg: msg, done: func() {
			s.mu.Lock()
			if x, ok := s.subs[k]; ok {
				x.LastEvening = date
				s.dirty = true
			}
			s.mu.Unlock()
		}})
	}
	if len(batch) == 0 {
		return 0
	}
	sent := s.sendAll(ctx, batch, now)
	s.Log.Info("push evening heads-up", "due", len(batch), "sent", sent)
	return sent
}
