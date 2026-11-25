package push

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"time"

	"solarradar/ingest/internal/aurora"
	"solarradar/ingest/internal/parse"
)

// Storm watches: when NOAA issues "WATCH: Geomagnetic Storm Category Gn
// Predicted", subscribers whose place could see aurora at that level (same
// Kp-needed rule and their own threshold) get ONE advance notice per watch.

var (
	watchTitle = regexp.MustCompile(`Geomagnetic Storm Category G([1-5]) Predicted`)
	watchDay   = regexp.MustCompile(`([A-Z][a-z]{2} \d{1,2}):\s+G([1-5])`)
)

// Watch is a parsed NOAA geomagnetic storm watch.
type Watch struct {
	Key  string // product id + issue time: unique per issued watch
	G    int
	Peak string // first day reaching G, e.g. "Nov 27"
}

// ParseWatch extracts the level and peak day; ok=false if not a G-storm watch.
func ParseWatch(a parse.Alert) (Watch, bool) {
	m := watchTitle.FindStringSubmatch(a.Title)
	if a.Kind != "WATCH" || m == nil {
		return Watch{}, false
	}
	g, _ := strconv.Atoi(m[1])
	w := Watch{Key: a.ID + "|" + a.Issued.Format(time.RFC3339), G: g}
	for _, d := range watchDay.FindAllStringSubmatch(a.Message, -1) {
		if lv, _ := strconv.Atoi(d[2]); lv == g {
			w.Peak = d[1]
			break
		}
	}
	return w, true
}

var gWord = []string{"", "minor", "moderate", "strong", "severe", "extreme"}

// thresholdMet: does a Kp of kp reach this subscriber's threshold at their place?
func thresholdMet(sub Subscription, kp float64) bool {
	need, ok := aurora.KpNeeded(aurora.GeomagneticLatitude(float64(sub.Lat), float64(sub.Lon)))
	lv := aurora.LevelFor(kp, need, ok)
	have := map[aurora.OutlookLevel]int{aurora.OutGood: 3, aurora.OutPossible: 2, aurora.OutCamera: 1}[lv]
	return have > 0 && have >= rank[sub.Level]
}

func (s *Service) watchesPath() string {
	return filepath.Join(filepath.Dir(s.path), "push_watches_sent.json")
}

func (s *Service) loadSentWatches() map[string]time.Time {
	m := map[string]time.Time{}
	if b, err := os.ReadFile(s.watchesPath()); err == nil {
		_ = json.Unmarshal(b, &m)
	}
	return m
}

// EvaluateWatches sends advance notices for new storm watches (issued < 24 h ago).
func (s *Service) EvaluateWatches(ctx context.Context) int {
	r := s.Hub.State("alerts").Get()
	if r == nil {
		return 0
	}
	now := s.Now()
	sent := s.loadSentWatches()
	total := 0
	// Each NOAA watch "SUPERSEDES ANY/ALL PRIOR WATCHES": only the newest counts
	// (alerts are newest first); older ones are marked handled, never sent.
	newest := true
	for _, a := range r.Data.(parse.Alerts).Items {
		w, ok := ParseWatch(a)
		if !ok {
			continue
		}
		if !newest {
			if sent[w.Key].IsZero() {
				sent[w.Key] = now
			}
			continue
		}
		newest = false
		if now.Sub(a.Issued) > 24*time.Hour || !sent[w.Key].IsZero() {
			continue
		}
		kp := float64(4 + w.G)
		when := "in the next days"
		if w.Peak != "" {
			when = "for " + w.Peak
		}
		// One notice per browser even if several of its places qualify; skip
		// browsers already notified by an earlier, incomplete attempt.
		s.mu.Lock()
		if s.watchDone == nil {
			s.watchDone = map[string]map[string]bool{}
		}
		done := s.watchDone[w.Key]
		if done == nil {
			done = map[string]bool{}
			s.watchDone[w.Key] = done
		}
		byEndpoint := map[string]Subscription{}
		for _, sub := range s.subs {
			if _, picked := byEndpoint[sub.Endpoint]; !picked && !done[sub.Endpoint] && thresholdMet(*sub, kp) {
				byEndpoint[sub.Endpoint] = *sub
			}
		}
		s.mu.Unlock()
		targets := make([]Subscription, 0, len(byEndpoint))
		for _, sub := range byEndpoint {
			targets = append(targets, sub)
		}
		batch := make([]delivery, 0, len(targets))
		for _, sub := range targets {
			msg, _ := json.Marshal(Message{
				Title: fmt.Sprintf("NOAA storm watch: G%d (%s) %s", w.G, gWord[w.G], when),
				Body:  fmt.Sprintf("A Kp %d storm would put aurora within view%s if skies are clear and dark. We'll alert you again if it happens.", int(kp), where(sub)),
				URL:   s.link(sub),
				Tag:   "watch",
			})
			ep := sub.Endpoint
			batch = append(batch, delivery{sub: sub, msg: msg, done: func() {
				s.mu.Lock()
				done[ep] = true
				s.mu.Unlock()
			}})
		}
		n, complete := s.sendAllComplete(ctx, batch, time.Time{})
		total += n
		// Only a fully attempted batch closes the watch; otherwise the rest
		// are retried next tick (already-notified browsers are skipped).
		if complete {
			sent[w.Key] = now
			s.mu.Lock()
			delete(s.watchDone, w.Key)
			s.mu.Unlock()
		}
	}
	// Forget watches older than a week; persist.
	for k, t := range sent {
		if now.Sub(t) > 7*24*time.Hour {
			delete(sent, k)
		}
	}
	if b, err := json.Marshal(sent); err == nil {
		tmp := s.watchesPath() + ".tmp"
		if os.WriteFile(tmp, b, 0o600) == nil {
			_ = os.Rename(tmp, s.watchesPath())
		}
	}
	if total > 0 {
		s.Log.Info("storm watch notices", "sent", total)
	}
	return total
}
