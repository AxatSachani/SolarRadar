package parse

import (
	"strings"
	"testing"
	"time"
)

// testdata/gfz_kp_archive.txt: the real GFZ header plus real rows (1932 start,
// Mar 1989, Oct 2003, May and Oct 2024, and the newest 40 days as fetched
// 2026-12-02).
func TestParseKpArchiveRealRows(t *testing.T) {
	res, err := ParseKpArchive(fixture(t, "gfz_kp_archive.txt"))
	if err != nil {
		t.Fatal(err)
	}
	a := res.Data.(KpArchive)
	if res.Rejected != 0 {
		t.Errorf("rejected %d real rows", res.Rejected)
	}
	find := func(d string) KpDay {
		for _, x := range a.Days {
			if x.Date.Format("2006-01-02") == d {
				return x
			}
		}
		t.Fatalf("day %s missing", d)
		return KpDay{}
	}
	if x := find("1989-03-13"); x.MaxKp != 9 || x.Ap != 246 || !x.Definitive {
		t.Errorf("1989-03-13: %+v", x)
	}
	if x := find("2024-05-11"); x.MaxKp != 9 || x.Ap != 271 {
		t.Errorf("2024-05-11: %+v", x)
	}
	if x := find("2024-10-10"); x.MaxKp != 8.667 {
		t.Errorf("2024-10-10: %+v", x)
	}
	last := a.Days[len(a.Days)-1]
	if last.Definitive {
		t.Errorf("newest day should be a nowcast (D=0): %+v", last)
	}
	if !res.DataTime.Equal(last.Date.Add(24 * time.Hour)) {
		t.Errorf("data time %v", res.DataTime)
	}
	if !a.Truncated() {
		t.Errorf("a 58-row sample must count as truncated")
	}
}

func TestKpArchiveLastReached(t *testing.T) {
	res, _ := ParseKpArchive(fixture(t, "gfz_kp_archive.txt"))
	a := res.Data.(KpArchive)
	now := time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC)
	d, n := a.LastReached(8.667, now)
	if d == nil || d.Date.Format("2006-01-02") != "2024-10-10" || n < 5 {
		t.Errorf("Kp 9-: %+v %d", d, n)
	}
	d, _ = a.LastReached(9, now)
	if d == nil || d.Date.Format("2006-01-02") != "2024-05-11" {
		t.Errorf("Kp 9: %+v", d)
	}
	// `before` excludes the current storm's own days.
	d, _ = a.LastReached(9, time.Date(2024, 5, 11, 0, 0, 0, 0, time.UTC))
	if d == nil || d.Date.Year() != 2003 {
		t.Errorf("before May 2024: %+v", d)
	}
}

func TestParseKpArchiveRejectsBadRows(t *testing.T) {
	good := "1989 03 13 20891 20891.5 2126  3  6.000  7.667  8.667  8.333  8.333  8.333  8.667  9.000   80  179  300  236  236  236  300  400   246 210    256.0    253.0 2"
	rows := []string{
		"# header",
		good,
		strings.Replace(good, "1989 03 13", "1989 02 30", 1), // impossible date
		strings.Replace(good, "1989 03 13", "1989 03 12", 1), // out of order
		"1989 03 14 20892 20892.5 2126  4 -1.000 -1.000 -1.000 -1.000 -1.000 -1.000 -1.000 -1.000   -1   -1   -1   -1   -1   -1   -1   -1    -1 235    266.7    263.8 2", // no Kp at all
		"1989 03 15 20893 20893.5 2126  5 12.000  4.000 -1.000  3.000  3.000  3.000  3.000  3.000   -1   -1   -1   -1   -1   -1   -1   -1    -1 235    266.7    263.8 2", // 12 dropped, -1 dropped
		"garbage",
	}
	res, err := ParseKpArchive([]byte(strings.Join(rows, "\n")))
	if err != nil {
		t.Fatal(err)
	}
	a := res.Data.(KpArchive)
	if len(a.Days) != 2 || res.Rejected != 4 {
		t.Fatalf("days=%d rejected=%d", len(a.Days), res.Rejected)
	}
	if a.Days[1].MaxKp != 4 || a.Days[1].Ap != -1 {
		t.Errorf("range check: %+v", a.Days[1])
	}
	if _, err := ParseKpArchive([]byte("# only a header\n")); err == nil {
		t.Error("empty file accepted")
	}
}
