package api

import (
	"math"
	"net/http"
	"strconv"
	"time"

	"solarradar/ingest/internal/feeds"
	"solarradar/ingest/internal/parse"
)

// ---------- /v1/storm/rank: "strongest since …" (D-045) ----------
//
// For the current NOAA 1-minute Kp estimate (or ?kp= for a level, in thirds),
// the most recent UT day in GFZ Potsdam's record since 1932 whose highest Kp
// reached it — excluding the last StormRecentDays UT days, which belong to the
// storm being ranked — and how many days in the record ever did.

const StormRecentDays = 3

type stormDay struct {
	Date       string  `json:"date"` // YYYY-MM-DD (UT)
	MaxKp      float64 `json:"maxKp"`
	Ap         *int    `json:"ap"`
	Definitive bool    `json:"definitive"`
}

type stormRankResp struct {
	feedView
	Kp          *float64   `json:"kp"`     // the level ranked
	KpTime      *time.Time `json:"kpTime"` // when that Kp was measured (nil for ?kp=)
	KpSource    string     `json:"kpSource"`
	From        *string    `json:"from"`        // first day of the record
	To          *string    `json:"to"`          // last day of the record
	Before      string     `json:"before"`      // days on/after this are excluded
	LastReached *stormDay  `json:"lastReached"` // nil: never before (or nothing to rank)
	DaysReached int        `json:"daysReached"` // days in the whole record with max Kp >= kp
	Attribution string     `json:"attribution"`
}

func (s *Server) stormRank(w http.ResponseWriter, r *http.Request) {
	now := s.Now()
	out := stormRankResp{Attribution: "Kp since 1932: GFZ Helmholtz Centre for Geosciences (CC BY 4.0), Matzka et al. 2021"}
	before := now.UTC().Truncate(24*time.Hour).AddDate(0, 0, -(StormRecentDays - 1))
	out.Before = before.Format("2006-01-02")
	var res *parse.Result
	out.feedView, res = s.view("kp_archive")

	if q := r.URL.Query().Get("kp"); q != "" {
		v, err := strconv.ParseFloat(q, 64)
		if err != nil || math.IsNaN(v) || v < 0 || v > 9 {
			writeError(w, http.StatusBadRequest, "kp must be 0–9")
			return
		}
		v = math.Round(v*3) / 3 // Kp comes in thirds
		out.Kp, out.KpSource = &v, "query"
	} else if st := s.Hub.State("kp_1m"); st != nil && st.Health(now).Status == feeds.Fresh {
		if rr := st.Get(); rr != nil {
			if p, ok := rr.Data.(parse.KpSeries).Latest(); ok {
				k, t := p.Kp, p.Time
				out.Kp, out.KpTime, out.KpSource = &k, &t, "NOAA SWPC 1-minute estimate"
			}
		}
	}

	if res != nil && out.Status != feeds.Down {
		a := res.Data.(parse.KpArchive)
		if len(a.Days) > 0 {
			f, l := a.Days[0].Date.Format("2006-01-02"), a.Days[len(a.Days)-1].Date.Format("2006-01-02")
			out.From, out.To = &f, &l
		}
		if out.Kp != nil {
			d, n := a.LastReached(*out.Kp-1e-6, before)
			out.DaysReached = n
			if d != nil {
				sd := stormDay{Date: d.Date.Format("2006-01-02"), MaxKp: d.MaxKp, Definitive: d.Definitive}
				if d.Ap >= 0 {
					ap := d.Ap
					sd.Ap = &ap
				}
				out.LastReached = &sd
			}
		}
	}
	writeJSON(w, 200, cacheSeries, out)
}
