package parse

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// GFZ Potsdam "Kp_ap_Ap_SN_F107_since_1932.txt" (D-045): one fixed-width row
// per UT day since 1932 with the eight 3-hour Kp values, ap, the daily Ap,
// sunspot number, F10.7 and a definitive flag. We keep only what the storm
// ranking needs — the day's highest Kp and its Ap — and never the sunspot
// number (CC BY-NC; the Kp/ap/Ap data are CC BY 4.0).

// KpDay is one UT day of the archive.
type KpDay struct {
	Date       time.Time `json:"date"` // 00:00 UT of the day
	MaxKp      float64   `json:"maxKp"`
	Ap         int       `json:"ap"` // -1 when GFZ marks it missing
	Definitive bool      `json:"definitive"`
}

// KpArchive is the whole record, oldest first.
type KpArchive struct {
	Days []KpDay
}

// MinArchiveDays: fewer rows than this means a truncated download.
const MinArchiveDays = 30000

// ParseKpArchive parses the GFZ daily file. Kp values outside 0–9 (GFZ marks
// missing as -1) are dropped; a day with no valid Kp is skipped, not filled.
func ParseKpArchive(b []byte) (Result, error) {
	sc := bufio.NewScanner(bytes.NewReader(b))
	sc.Buffer(make([]byte, 0, 1024), 4096)
	var out KpArchive
	rejected := 0
	var prev time.Time
	for sc.Scan() {
		line := sc.Text()
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		f := strings.Fields(line)
		if len(f) != 28 {
			rejected++
			continue
		}
		y, e1 := strconv.Atoi(f[0])
		m, e2 := strconv.Atoi(f[1])
		d, e3 := strconv.Atoi(f[2])
		if e1 != nil || e2 != nil || e3 != nil || y < 1932 || m < 1 || m > 12 || d < 1 || d > 31 {
			rejected++
			continue
		}
		day := time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC)
		if day.Day() != d || (!prev.IsZero() && !day.After(prev)) {
			rejected++ // impossible date or out of order
			continue
		}
		maxKp, valid := -1.0, 0
		for i := 7; i < 15; i++ {
			v, err := strconv.ParseFloat(f[i], 64)
			if err != nil || math.IsNaN(v) || v < 0 || v > 9 {
				continue
			}
			valid++
			if v > maxKp {
				maxKp = v
			}
		}
		if valid == 0 {
			rejected++
			continue
		}
		ap, err := strconv.Atoi(f[23])
		if err != nil || ap < 0 || ap > 400 {
			ap = -1
		}
		def := f[27] == "1" || f[27] == "2"
		out.Days = append(out.Days, KpDay{Date: day, MaxKp: math.Round(maxKp*1000) / 1000, Ap: ap, Definitive: def})
		prev = day
	}
	if err := sc.Err(); err != nil {
		return Result{}, fmt.Errorf("gfz kp archive: %w", err)
	}
	if len(out.Days) == 0 {
		return Result{}, errors.New("gfz kp archive: no valid days")
	}
	last := out.Days[len(out.Days)-1].Date
	return Result{Data: out, DataTime: last.Add(24 * time.Hour), Rejected: rejected}, nil
}

// Truncated reports whether the archive is too short to be the full record.
func (a KpArchive) Truncated() bool { return len(a.Days) < MinArchiveDays }

// LastReached is the most recent day strictly before `before` whose highest
// Kp was at least kp, and how many days in the whole record reached it.
func (a KpArchive) LastReached(kp float64, before time.Time) (day *KpDay, count int) {
	const eps = 1e-6
	for i := len(a.Days) - 1; i >= 0; i-- {
		x := &a.Days[i]
		if x.MaxKp+eps < kp {
			continue
		}
		count++
		if day == nil && x.Date.Before(before) {
			day = x
		}
	}
	return day, count
}
