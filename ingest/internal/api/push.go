package api

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"

	"solarradar/ingest/internal/push"
)

// The only write endpoints (D-017). Same-origin JSON, 4 KB max, rate-limited.

func (s *Server) routesPush(mux *http.ServeMux, rl *rateLimiter) {
	mux.HandleFunc("GET /v1/push/key", func(w http.ResponseWriter, _ *http.Request) {
		if s.Push == nil {
			writeJSON(w, 200, "no-store", map[string]any{"enabled": false})
			return
		}
		writeJSON(w, 200, "public, max-age=3600", map[string]any{"enabled": true, "publicKey": s.Push.VAPID.PublicKey()})
	})
	mux.Handle("POST /v1/push/subscribe", rl.wrap(http.HandlerFunc(s.pushSubscribe)))
	mux.Handle("POST /v1/push/unsubscribe", rl.wrap(http.HandlerFunc(s.pushUnsubscribe)))
	mux.Handle("POST /v1/push/test", rl.wrap(http.HandlerFunc(s.pushTest)))
	mux.Handle("POST /v1/push/places", rl.wrap(http.HandlerFunc(s.pushPlaces)))
}

func readJSON(w http.ResponseWriter, r *http.Request, into any) bool {
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if ct != "application/json" {
		// Also blocks cross-site HTML form posts (they can't send JSON).
		writeError(w, http.StatusUnsupportedMediaType, "send application/json")
		return false
	}
	dec := json.NewDecoder(io.LimitReader(r.Body, 4<<10))
	dec.DisallowUnknownFields()
	if err := dec.Decode(into); err != nil {
		writeError(w, http.StatusBadRequest, "malformed JSON")
		return false
	}
	return true
}

type subscribeReq struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
	ExpirationTime *float64 `json:"expirationTime"`
	Lat            *float64 `json:"lat"` // required: a missing value must not become 0°
	Lon            *float64 `json:"lon"`
	Level          string   `json:"level"`
	Label          string   `json:"label"`
	// Optional conditions (D-043).
	ClearOnly bool   `json:"clearOnly"`
	QuietFrom *int   `json:"quietFrom"`
	QuietTo   *int   `json:"quietTo"`
	Evening   bool   `json:"evening"`
	TZ        string `json:"tz"`
}

func (s *Server) pushSubscribe(w http.ResponseWriter, r *http.Request) {
	if s.Push == nil {
		writeError(w, http.StatusServiceUnavailable, "alerts are not enabled")
		return
	}
	var req subscribeReq
	if !readJSON(w, r, &req) {
		return
	}
	if req.Lat == nil || req.Lon == nil {
		writeError(w, http.StatusBadRequest, "lat and lon are required")
		return
	}
	// Round again server-side: we never store anything finer than 1° (D-006).
	lat, ok1 := parseCoord(ftoa(*req.Lat), -90, 90)
	lon, ok2 := parseCoord(ftoa(*req.Lon), -180, 180)
	if !ok1 || !ok2 {
		writeError(w, http.StatusBadRequest, "bad location")
		return
	}
	err := s.Push.Subscribe(push.Subscription{
		Endpoint: req.Endpoint, P256dh: req.Keys.P256dh, Auth: req.Keys.Auth,
		Lat: lat, Lon: lon, Level: strings.ToLower(req.Level), Label: req.Label,
		ClearOnly: req.ClearOnly, QuietFrom: req.QuietFrom, QuietTo: req.QuietTo, Evening: req.Evening, TZ: req.TZ,
	})
	switch {
	case errors.Is(err, push.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid subscription")
	case errors.Is(err, push.ErrPlaces):
		writeError(w, http.StatusConflict, "this browser already has the maximum of 5 alert places")
	case errors.Is(err, push.ErrFull):
		writeError(w, http.StatusServiceUnavailable, "alert capacity reached, try later")
	case err != nil:
		s.Log.Error("push subscribe", "err", err)
		writeError(w, http.StatusInternalServerError, "could not save")
	default:
		writeJSON(w, 201, "no-store", map[string]any{"ok": true, "lat": lat, "lon": lon})
	}
}

type endpointReq struct {
	Endpoint string   `json:"endpoint"`
	Lat      *float64 `json:"lat"` // unsubscribe: optional, one place
	Lon      *float64 `json:"lon"`
}

func (s *Server) pushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var req endpointReq
	if s.Push == nil || !readJSON(w, r, &req) {
		if s.Push == nil {
			writeError(w, http.StatusServiceUnavailable, "alerts are not enabled")
		}
		return
	}
	var lat, lon *int
	if req.Lat != nil && req.Lon != nil {
		la, ok1 := parseCoord(ftoa(*req.Lat), -90, 90)
		lo, ok2 := parseCoord(ftoa(*req.Lon), -180, 180)
		if !ok1 || !ok2 {
			writeError(w, http.StatusBadRequest, "bad location")
			return
		}
		lat, lon = &la, &lo
	}
	if err := s.Push.Unsubscribe(req.Endpoint, lat, lon); err != nil && !errors.Is(err, push.ErrUnknown) {
		writeError(w, http.StatusInternalServerError, "could not save")
		return
	}
	writeJSON(w, 200, "no-store", map[string]any{"ok": true}) // idempotent
}

func (s *Server) pushTest(w http.ResponseWriter, r *http.Request) {
	var req endpointReq
	if s.Push == nil || !readJSON(w, r, &req) {
		if s.Push == nil {
			writeError(w, http.StatusServiceUnavailable, "alerts are not enabled")
		}
		return
	}
	switch err := s.Push.Test(r.Context(), req.Endpoint); {
	case errors.Is(err, push.ErrUnknown):
		writeError(w, http.StatusNotFound, "not subscribed")
	case errors.Is(err, push.ErrTooSoon):
		writeError(w, http.StatusTooManyRequests, "one test per minute")
	case err != nil:
		writeError(w, http.StatusBadGateway, "the push service did not accept the test")
	default:
		writeJSON(w, 200, "no-store", map[string]any{"ok": true})
	}
}

// pushPlaces lists a browser's alert places (POST so the endpoint, which acts
// as the credential, never appears in URLs or logs).
func (s *Server) pushPlaces(w http.ResponseWriter, r *http.Request) {
	var req endpointReq
	if s.Push == nil || !readJSON(w, r, &req) {
		if s.Push == nil {
			writeError(w, http.StatusServiceUnavailable, "alerts are not enabled")
		}
		return
	}
	writeJSON(w, 200, "no-store", map[string]any{"places": s.Push.Places(req.Endpoint)})
}
