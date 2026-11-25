package feeds

import (
	"sync"
	"time"

	"solarradar/ingest/internal/parse"
)

// Status is a feed's health as shown to users (§6: fresh / stale / down).
type Status string

const (
	Fresh Status = "fresh"
	Stale Status = "stale"
	Down  Status = "down"
)

// FailuresForDown is how many consecutive failed polls, combined with stale
// data, turn "stale" into "down".
const FailuresForDown = 3

// State is the live state of one feed. Safe for concurrent use.
type State struct {
	Feed Feed

	mu           sync.RWMutex
	result       *parse.Result // last good parse; nil = never had data
	lastSuccess  time.Time     // last poll that yielded valid (or unchanged) data
	lastAttempt  time.Time
	lastError    string
	failures     int // consecutive
	etag         string
	lastModified string
}

// Health is the public, JSON-serializable view of a feed's state.
type Health struct {
	ID          string     `json:"id"`
	Status      Status     `json:"status"`
	DataTime    *time.Time `json:"dataTime"`
	DataAgeSec  *int64     `json:"dataAgeSeconds"`
	LastSuccess *time.Time `json:"lastSuccess"`
	LastAttempt *time.Time `json:"lastAttempt"`
	Failures    int        `json:"consecutiveFailures"`
	LastError   string     `json:"lastError,omitempty"`
	Rejected    int        `json:"rejectedRows"`
	StaleAfter  int64      `json:"staleAfterSeconds"`
	Cadence     int64      `json:"cadenceSeconds"`
	Source      string     `json:"source"` // public upstream URL (no secrets: keys go in headers)
}

// Get returns the last good result (nil if none) — callers must treat nil as
// "no data", never substitute anything.
func (s *State) Get() *parse.Result {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.result
}

// age returns how old the data is. For non-time-indexed feeds (alerts) it is
// the time since the last successful poll.
func (s *State) ageLocked(now time.Time) (time.Duration, bool) {
	if s.result == nil {
		return 0, false
	}
	ref := s.result.DataTime
	if ref.IsZero() {
		ref = s.lastSuccess
	}
	age := now.Sub(ref)
	if age < 0 { // upstream timestamps slightly ahead of our clock
		age = 0
	}
	return age, true
}

// Health computes the feed's status at time now.
func (s *State) Health(now time.Time) Health {
	s.mu.RLock()
	defer s.mu.RUnlock()
	h := Health{ID: s.Feed.ID, Failures: s.failures, LastError: s.lastError, StaleAfter: int64(s.Feed.StaleAfter.Seconds()),
		Cadence: int64(s.Feed.Cadence.Seconds()), Source: s.Feed.URL}
	if !s.lastSuccess.IsZero() {
		t := s.lastSuccess
		h.LastSuccess = &t
	}
	if !s.lastAttempt.IsZero() {
		t := s.lastAttempt
		h.LastAttempt = &t
	}
	age, ok := s.ageLocked(now)
	if !ok {
		h.Status = Down
		return h
	}
	if s.result != nil {
		h.Rejected = s.result.Rejected
		if !s.result.DataTime.IsZero() {
			dt := s.result.DataTime
			h.DataTime = &dt
		}
	}
	sec := int64(age.Seconds())
	h.DataAgeSec = &sec
	switch {
	case age > s.Feed.StaleAfter && s.failures >= FailuresForDown:
		h.Status = Down
	case age > s.Feed.StaleAfter:
		h.Status = Stale
	default:
		h.Status = Fresh
	}
	return h
}

// Status is a shortcut for Health(now).Status.
func (s *State) Status(now time.Time) Status { return s.Health(now).Status }

// setSuccess stores a new good result.
func (s *State) setSuccess(r parse.Result, at time.Time, etag, lastMod string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.result = &r
	s.lastSuccess = at
	s.lastAttempt = at
	s.failures = 0
	s.lastError = ""
	s.etag, s.lastModified = etag, lastMod
}

// setNotModified records a 304: upstream reachable, data unchanged.
func (s *State) setNotModified(at time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastSuccess = at
	s.lastAttempt = at
	s.failures = 0
	s.lastError = ""
}

// setFailure records a failed poll. The last good result is KEPT (served with
// its true timestamp, so the UI can say how old it is).
func (s *State) setFailure(at time.Time, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastAttempt = at
	s.failures++
	s.lastError = err.Error()
}

func (s *State) validators() (etag, lastMod string, haveData bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.etag, s.lastModified, s.result != nil
}

// Load seeds state from a persisted snapshot (startup). lastSuccess is the
// ORIGINAL fetch time, so a restart never makes old data look fresh.
func (s *State) Load(r parse.Result, fetchedAt time.Time, etag, lastMod string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.result = &r
	s.lastSuccess = fetchedAt
	s.etag, s.lastModified = etag, lastMod
}

// Set is for tests and tools that inject a parsed result directly.
func (s *State) Set(r parse.Result, at time.Time) { s.setSuccess(r, at, "", "") }

// Hub holds every feed's state, keyed by ID.
type Hub struct {
	order  []string
	states map[string]*State
}

func NewHub(fs []Feed) *Hub {
	h := &Hub{states: map[string]*State{}}
	for _, f := range fs {
		h.order = append(h.order, f.ID)
		h.states[f.ID] = &State{Feed: f}
	}
	return h
}

// State returns a feed's state (nil if unknown ID).
func (h *Hub) State(id string) *State { return h.states[id] }

// All returns states in registry order.
func (h *Hub) All() []*State {
	out := make([]*State, 0, len(h.order))
	for _, id := range h.order {
		out = append(out, h.states[id])
	}
	return out
}
