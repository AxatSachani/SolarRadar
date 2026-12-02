package api

import (
	"net/http/httptest"
	"testing"
)

// A client can send CF-Connecting-IP or X-Forwarded-For itself; each is only
// believed in the deployment that sets it (D-051), so a spoofed header can't
// buy a fresh rate-limit bucket.
func TestClientKeyTrustsOnlyTheConfiguredProxyHeader(t *testing.T) {
	req := httptest.NewRequest("POST", "/v1/sightings", nil)
	req.RemoteAddr = "203.0.113.7:5555"
	req.Header.Set("CF-Connecting-IP", "198.51.100.1")
	req.Header.Set("X-Forwarded-For", "192.0.2.9, 10.0.0.1")
	for mode, want := range map[string]string{
		"":              "203.0.113.7",
		ProxyXFF:        "192.0.2.9",
		ProxyCloudflare: "198.51.100.1",
	} {
		if got := newRateLimiter(60, 10, mode).clientKey(req); got != want {
			t.Errorf("mode %q: key %q, want %q", mode, got, want)
		}
	}
	// Cloudflare mode without the header falls back to the socket address.
	plain := httptest.NewRequest("GET", "/", nil)
	plain.RemoteAddr = "203.0.113.8:1"
	if got := newRateLimiter(60, 10, ProxyCloudflare).clientKey(plain); got != "203.0.113.8" {
		t.Errorf("fallback: %q", got)
	}
}
