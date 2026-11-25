package feeds

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"math/rand/v2"
	"net/http"
	"strconv"
	"time"

	"solarradar/ingest/internal/store"
)

const (
	requestTimeout = 20 * time.Second
	maxBodyBytes   = 32 << 20 // 32 MiB; largest real payload is ~3 MB
	backoffBase    = 30 * time.Second
	backoffMax     = 10 * time.Minute
)

// Runner polls every feed on its own schedule.
type Runner struct {
	Hub       *Hub
	Store     *store.Store // may be nil (tests)
	Client    *http.Client
	UserAgent string
	Log       *slog.Logger
	Now       func() time.Time
}

func NewRunner(h *Hub, st *store.Store, ua string, log *slog.Logger) *Runner {
	return &Runner{
		Hub:       h,
		Store:     st,
		Client:    &http.Client{}, // per-request timeouts via context (Feed.Timeout)
		UserAgent: ua,
		Log:       log,
		Now:       func() time.Time { return time.Now().UTC() },
	}
}

// LoadPersisted seeds every feed from disk. Payloads that no longer parse
// (e.g. after a parser change) are skipped, not "repaired".
func (r *Runner) LoadPersisted() {
	if r.Store == nil {
		return
	}
	for _, st := range r.Hub.All() {
		body, m, err := r.Store.Load(st.Feed.ID)
		if errors.Is(err, store.ErrNotFound) {
			continue
		} else if err != nil {
			r.Log.Warn("load persisted failed", "feed", st.Feed.ID, "err", err)
			continue
		}
		h := http.Header{}
		if m.LastModified != "" {
			h.Set("Last-Modified", m.LastModified)
		}
		res, err := st.Feed.Parse(body, h)
		if err != nil {
			r.Log.Warn("persisted payload no longer parses; ignoring", "feed", st.Feed.ID, "err", err)
			continue
		}
		st.Load(res, m.FetchedAt, m.ETag, m.LastModified)
		r.Log.Info("loaded persisted", "feed", st.Feed.ID, "dataTime", res.DataTime, "fetchedAt", m.FetchedAt)
	}
}

// Start launches one goroutine per feed. Returns immediately.
func (r *Runner) Start(ctx context.Context) {
	for _, st := range r.Hub.All() {
		go r.loop(ctx, st)
	}
}

func (r *Runner) loop(ctx context.Context, st *State) {
	// Spread start-up so we don't hit upstream with every feed at once.
	if !sleep(ctx, time.Duration(rand.Int64N(int64(5*time.Second)))) {
		return
	}
	for {
		retryAfter, err := r.Poll(ctx, st)
		wait := st.Feed.Cadence
		if err != nil {
			h := st.Health(r.Now())
			wait = backoff(h.Failures, retryAfter)
			r.Log.Warn("poll failed", "feed", st.Feed.ID, "failures", h.Failures, "retryIn", wait.Round(time.Second), "err", err)
		}
		if !sleep(ctx, wait) {
			return
		}
	}
}

// backoff: exponential from 30 s, capped at 10 min, ±20% jitter, never less
// than an upstream Retry-After.
func backoff(failures int, retryAfter time.Duration) time.Duration {
	if failures < 1 {
		failures = 1
	}
	d := time.Duration(float64(backoffBase) * math.Pow(2, float64(failures-1)))
	if d > backoffMax {
		d = backoffMax
	}
	jitter := 0.8 + rand.Float64()*0.4
	d = time.Duration(float64(d) * jitter)
	if retryAfter > d {
		d = retryAfter
	}
	return d
}

func sleep(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

// HTTPError is a non-2xx/304 upstream response.
type HTTPError struct{ Code int }

func (e HTTPError) Error() string { return fmt.Sprintf("upstream HTTP %d", e.Code) }

// Poll fetches one feed once. It returns any Retry-After the upstream asked for.
func (r *Runner) Poll(ctx context.Context, st *State) (time.Duration, error) {
	now := r.Now()
	timeout := requestTimeout
	if st.Feed.Timeout > 0 {
		timeout = st.Feed.Timeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, st.Feed.RequestURL(now), nil)
	if err != nil {
		st.setFailure(now, err)
		return 0, err
	}
	for k, v := range st.Feed.Header {
		req.Header[k] = v
	}
	req.Header.Set("User-Agent", r.UserAgent)
	// Go's transport adds Accept-Encoding: gzip and decodes transparently as
	// long as we don't set the header ourselves.
	if etag, lm, have := st.validators(); have {
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
		if lm != "" {
			req.Header.Set("If-Modified-Since", lm)
		}
	}
	resp, err := r.Client.Do(req)
	if err != nil {
		st.setFailure(now, err)
		return 0, err
	}
	defer resp.Body.Close()

	switch {
	case resp.StatusCode == http.StatusNotModified:
		io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
		st.setNotModified(now)
		return 0, nil
	case resp.StatusCode != http.StatusOK:
		io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
		var ra time.Duration
		if secs, err := strconv.Atoi(resp.Header.Get("Retry-After")); err == nil && secs > 0 {
			ra = time.Duration(secs) * time.Second
		}
		e := HTTPError{Code: resp.StatusCode}
		st.setFailure(now, e)
		return ra, e
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes+1))
	if err != nil {
		st.setFailure(now, err)
		return 0, err
	}
	if len(body) > maxBodyBytes {
		e := fmt.Errorf("payload exceeds %d bytes", maxBodyBytes)
		st.setFailure(now, e)
		return 0, e
	}
	res, err := st.Feed.Parse(body, resp.Header)
	if err != nil {
		// Keep the last good value; do NOT store validators so the next poll
		// re-downloads instead of getting a 304 for a payload we rejected.
		e := fmt.Errorf("parse: %w", err)
		st.setFailure(now, e)
		return 0, e
	}
	etag, lm := resp.Header.Get("ETag"), resp.Header.Get("Last-Modified")
	st.setSuccess(res, now, etag, lm)
	if r.Store != nil {
		if err := r.Store.Save(st.Feed.ID, body, store.Meta{FetchedAt: now, ETag: etag, LastModified: lm}); err != nil {
			r.Log.Error("persist failed", "feed", st.Feed.ID, "err", err)
		}
	}
	return 0, nil
}
