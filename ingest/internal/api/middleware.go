package api

import (
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type statusRecorder struct {
	http.ResponseWriter
	code int
}

func (r *statusRecorder) WriteHeader(c int) { r.code = c; r.ResponseWriter.WriteHeader(c) }

// withCommon adds security headers, CORS, panic recovery and access logging.
func (s *Server) withCommon(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Cross-Origin-Resource-Policy", "same-site")
		if origin := r.Header.Get("Origin"); origin != "" && s.allowedOrigin(origin) {
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Methods", "GET, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		// The only write endpoints: push subscriptions and sighting reports.
		write := r.Method == http.MethodPost && (strings.HasPrefix(r.URL.Path, "/v1/push/") || r.URL.Path == "/v1/sightings")
		if r.Method != http.MethodGet && r.Method != http.MethodHead && !write {
			writeError(w, http.StatusMethodNotAllowed, "read-only API")
			return
		}
		rec := &statusRecorder{ResponseWriter: w, code: 200}
		defer func() {
			if p := recover(); p != nil {
				s.Log.Error("panic", "path", r.URL.Path, "panic", p)
				writeError(rec, http.StatusInternalServerError, "internal error")
			}
			// Note: we log the path but never query strings (they carry coarse
			// location) or client IPs (§9 privacy).
			s.Log.Debug("req", "path", r.URL.Path, "code", rec.code, "ms", time.Since(start).Milliseconds())
		}()
		next.ServeHTTP(rec, r)
	})
}

func (s *Server) allowedOrigin(o string) bool {
	for _, a := range s.AllowedOrigins {
		if a == "*" || strings.EqualFold(a, o) {
			return true
		}
	}
	return false
}

// rateLimiter is a small per-client token bucket. The CDN absorbs nearly all
// traffic; this only protects the origin from a single abusive client.
type rateLimiter struct {
	mu      sync.Mutex
	buckets map[string]*bucket
	rate    float64 // tokens per second
	burst   float64
	proxy   string // "", ProxyXFF or ProxyCloudflare: which header names the client
	log     *slog.Logger
}

// Proxy modes for TRUST_PROXY.
const (
	ProxyXFF        = "xff"
	ProxyCloudflare = "cloudflare"
)

type bucket struct {
	tokens float64
	last   time.Time
}

func newRateLimiter(perMinute, burst int, proxy string) *rateLimiter {
	rl := &rateLimiter{buckets: map[string]*bucket{}, rate: float64(perMinute) / 60, burst: float64(burst), proxy: proxy}
	go func() {
		for range time.Tick(5 * time.Minute) {
			rl.mu.Lock()
			for k, b := range rl.buckets {
				if time.Since(b.last) > 10*time.Minute {
					delete(rl.buckets, k)
				}
			}
			rl.mu.Unlock()
		}
	}()
	return rl
}

func (rl *rateLimiter) clientKey(r *http.Request) string {
	// A client can send any header it likes, so each one is trusted only in
	// the deployment that sets it (D-051):
	//   ProxyCloudflare: CF-Connecting-IP — ONLY when the origin accepts
	//     traffic from Cloudflare alone (firewall), else it is spoofable.
	//   ProxyXFF: X-Forwarded-For as set by our Caddy, which replaces any
	//     value sent by an untrusted client with the real address.
	switch rl.proxy {
	case ProxyCloudflare:
		if ip := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); ip != "" {
			return ip
		}
	case ProxyXFF:
		if xf := r.Header.Get("X-Forwarded-For"); xf != "" {
			return strings.TrimSpace(strings.Split(xf, ",")[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (rl *rateLimiter) allow(key string, now time.Time) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	b, ok := rl.buckets[key]
	if !ok {
		b = &bucket{tokens: rl.burst, last: now}
		rl.buckets[key] = b
	}
	b.tokens += now.Sub(b.last).Seconds() * rl.rate
	if b.tokens > rl.burst {
		b.tokens = rl.burst
	}
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

func (rl *rateLimiter) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !rl.allow(rl.clientKey(r), time.Now()) {
			w.Header().Set("Retry-After", "30")
			writeError(w, http.StatusTooManyRequests, "rate limited")
			return
		}
		next.ServeHTTP(w, r)
	})
}
