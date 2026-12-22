package api

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/push"
)

func pushServer(t *testing.T) http.Handler {
	t.Helper()
	hub := feeds.NewHub(feeds.RegistryWith("x"))
	ps, err := push.NewService(t.TempDir(), hub, slog.New(slog.NewTextHandler(io.Discard, nil)), "https://aurora.example.org", "")
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{Hub: hub, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Now: func() time.Time { return fixtureNow }, Push: ps}
	return s.Handler()
}

func post(h http.Handler, path, ct, body string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	if ct != "" {
		req.Header.Set("Content-Type", ct)
	}
	h.ServeHTTP(rec, req)
	return rec
}

func TestPushEndpoints(t *testing.T) {
	h := pushServer(t)
	var key struct {
		Enabled   bool   `json:"enabled"`
		PublicKey string `json:"publicKey"`
	}
	get(t, h, "/v1/push/key", &key)
	if !key.Enabled || len(key.PublicKey) != 87 {
		t.Fatalf("key = %+v", key)
	}
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	e := base64.RawURLEncoding.EncodeToString
	good := `{"endpoint":"https://fcm.googleapis.com/fcm/send/x1","keys":{"p256dh":"` + e(ua.PublicKey().Bytes()) + `","auth":"` + e(auth) + `"},"expirationTime":null,"lat":64.84,"lon":-147.72,"level":"possible","label":"Fairbanks"}`

	if rec := post(h, "/v1/push/subscribe", "text/plain", good); rec.Code != 415 {
		t.Errorf("form-style post → %d, want 415", rec.Code)
	}
	if rec := post(h, "/v1/push/subscribe", "application/json", strings.Replace(good, "fcm.googleapis.com", "169.254.169.254", 1)); rec.Code != 400 {
		t.Errorf("SSRF endpoint → %d", rec.Code)
	}
	if rec := post(h, "/v1/push/subscribe", "application/json", strings.Replace(good, `"lat":64.84,"lon":-147.72,`, "", 1)); rec.Code != 400 {
		t.Errorf("missing lat/lon → %d, want 400", rec.Code)
	}
	if rec := post(h, "/v1/push/subscribe", "application/json", `{"endpoint":"x","extra":1}`); rec.Code != 400 {
		t.Errorf("unknown fields → %d", rec.Code)
	}
	rec := post(h, "/v1/push/subscribe", "application/json", good)
	if rec.Code != 201 || !strings.Contains(rec.Body.String(), `"lat":65`) || !strings.Contains(rec.Body.String(), `"lon":-148`) {
		t.Fatalf("subscribe → %d %s", rec.Code, rec.Body.String())
	}
	if rec := post(h, "/v1/push/unsubscribe", "application/json", `{"endpoint":"https://fcm.googleapis.com/fcm/send/x1"}`); rec.Code != 200 {
		t.Errorf("unsubscribe → %d", rec.Code)
	}
	if rec := post(h, "/v1/push/test", "application/json", `{"endpoint":"https://fcm.googleapis.com/fcm/send/x1"}`); rec.Code != 404 {
		t.Errorf("test after unsubscribe → %d", rec.Code)
	}
	// Writes are refused everywhere else.
	if rec := post(h, "/v1/now", "application/json", "{}"); rec.Code != 405 {
		t.Errorf("POST /v1/now → %d", rec.Code)
	}
}

func TestPushDisabled(t *testing.T) {
	h := newTestServer(t)
	var key struct {
		Enabled bool `json:"enabled"`
	}
	get(t, h, "/v1/push/key", &key)
	if key.Enabled {
		t.Errorf("push should be disabled without a service")
	}
}

func TestPushPlacesListing(t *testing.T) {
	h := pushServer(t)
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	e := base64.RawURLEncoding.EncodeToString
	body := `{"endpoint":"https://fcm.googleapis.com/fcm/send/p1","keys":{"p256dh":"` + e(ua.PublicKey().Bytes()) + `","auth":"` + e(auth) + `"},"lat":64.8,"lon":-147.7,"level":"possible","label":"Fairbanks"}`
	post(h, "/v1/push/subscribe", "application/json", body)
	rec := post(h, "/v1/push/places", "application/json", `{"endpoint":"https://fcm.googleapis.com/fcm/send/p1"}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"lat":65`) || strings.Contains(rec.Body.String(), "p256dh") {
		t.Errorf("places → %d %s", rec.Code, rec.Body.String())
	}
}
