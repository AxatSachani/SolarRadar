package parse

import (
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Alert is one NOAA SWPC alert/watch/warning/summary message.
type Alert struct {
	ID      string    `json:"id"`     // NOAA product id, e.g. "A20F"
	Issued  time.Time `json:"issued"` // UTC
	Kind    string    `json:"kind"`   // WATCH | WARNING | ALERT | SUMMARY | CANCEL | OTHER
	Title   string    `json:"title"`  // headline line, e.g. "WATCH: Geomagnetic Storm Category G1 Predicted"
	Message string    `json:"message"`
}

type Alerts struct {
	Items []Alert `json:"items"` // newest first
}

// MaxAlerts bounds what we keep; NOAA's feed holds weeks of history.
const MaxAlerts = 30

var headlineRe = regexp.MustCompile(`(?m)^(EXTENDED WARNING|WARNING|WATCH|ALERT|SUMMARY|CANCEL[A-Z ]*):\s*(.*)$`)

func classify(msg string) (kind, title string) {
	m := headlineRe.FindStringSubmatch(msg)
	if m == nil {
		return "OTHER", ""
	}
	k := m[1]
	switch {
	case strings.HasPrefix(k, "CANCEL"):
		k = "CANCEL"
	case k == "EXTENDED WARNING":
		k = "WARNING"
	}
	return k, strings.TrimSpace(m[1] + ": " + m[2])
}

// ParseAlerts parses products/alerts.json. Messages mix CRLF and LF; we
// normalize to LF. The list is not time-indexed for freshness purposes (a quiet
// Sun legitimately produces no alerts for days), so DataTime stays zero.
func ParseAlerts(b []byte) (Result, error) {
	var rows []struct {
		ProductID string `json:"product_id"`
		Issued    string `json:"issue_datetime"`
		Message   string `json:"message"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		return Result{}, fmt.Errorf("alerts: %w", err)
	}
	rej := 0
	var items []Alert
	for _, r := range rows {
		t, err := ParseTime(r.Issued)
		if err != nil || r.ProductID == "" {
			rej++
			continue
		}
		msg := strings.TrimSpace(strings.ReplaceAll(r.Message, "\r\n", "\n"))
		kind, title := classify(msg)
		items = append(items, Alert{ID: r.ProductID, Issued: t, Kind: kind, Title: title, Message: msg})
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].Issued.After(items[j].Issued) })
	if len(items) > MaxAlerts {
		items = items[:MaxAlerts]
	}
	// An empty list is valid (quiet Sun). Only unparseable JSON is an error.
	return Result{Data: Alerts{Items: items}, Rejected: rej}, nil
}
