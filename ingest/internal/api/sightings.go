package api

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"solarradar/ingest/internal/sightings"
)

// "I see aurora" reports (D-032): unverified, kept apart from all measured
// and modeled data. One write endpoint (rate-limited, same rules as push)
// and one aggregated read.

func (s *Server) routesSightings(mux *http.ServeMux, rl *rateLimiter) {
	mux.Handle("POST /v1/sightings", rl.wrap(http.HandlerFunc(s.sightingAdd)))
	mux.HandleFunc("GET /v1/sightings", s.sightingList)
}

type sightingReq struct {
	Lat       *float64 `json:"lat"`
	Lon       *float64 `json:"lon"`
	Intensity string   `json:"intensity"`
	Client    string   `json:"client"`
}

func (s *Server) sightingAdd(w http.ResponseWriter, r *http.Request) {
	if s.Sightings == nil {
		writeError(w, http.StatusServiceUnavailable, "sighting reports are not enabled")
		return
	}
	var req sightingReq
	if !readJSON(w, r, &req) {
		return
	}
	if req.Lat == nil || req.Lon == nil {
		writeError(w, http.StatusBadRequest, "lat and lon are required")
		return
	}
	// Whole degrees only, like every location we store (D-006).
	lat, ok1 := parseCoord(ftoa(*req.Lat), -90, 90)
	lon, ok2 := parseCoord(ftoa(*req.Lon), -180, 180)
	if !ok1 || !ok2 {
		writeError(w, http.StatusBadRequest, "bad location")
		return
	}
	now := s.Now()
	rep, replaced, err := s.Sightings.Add(lat, lon, sightings.Intensity(req.Intensity), req.Client, now)
	switch {
	case err == nil:
	case errors.Is(err, sightings.ErrDaylight), errors.Is(err, sightings.ErrTooSoon):
		writeError(w, http.StatusConflict, err.Error())
		return
	case errors.Is(err, sightings.ErrBusy):
		w.Header().Set("Retry-After", "600")
		writeError(w, http.StatusTooManyRequests, err.Error())
		return
	default:
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	cells := s.Sightings.Cells(time.Hour, now)
	writeJSON(w, http.StatusCreated, "no-store", map[string]any{
		"report":   map[string]any{"time": rep.Time, "lat": rep.Lat, "lon": rep.Lon, "intensity": rep.Intensity},
		"replaced": replaced,
		"near":     sightings.Near(cells, float64(lat), float64(lon), 300),
	})
}

func (s *Server) sightingList(w http.ResponseWriter, r *http.Request) {
	if s.Sightings == nil {
		writeJSON(w, 200, "no-store", map[string]any{"enabled": false, "cells": []any{}, "total": 0})
		return
	}
	hours := 3
	if h, err := strconv.Atoi(r.URL.Query().Get("hours")); err == nil && h >= 1 && h <= 24 {
		hours = h
	}
	now := s.Now()
	cells := s.Sightings.Cells(time.Duration(hours)*time.Hour, now)
	total := 0
	for _, c := range cells {
		total += c.Count
	}
	writeJSON(w, 200, "public, max-age=30", map[string]any{
		"enabled":     true,
		"generatedAt": now,
		"hours":       hours,
		"total":       total,
		"cells":       cells,
		"note":        "Unverified reports from visitors, ~100 km cells. Not used in any forecast.",
	})
}
