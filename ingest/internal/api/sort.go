package api

import "sort"

func sortRows(rows []windRow) {
	sort.Slice(rows, func(i, j int) bool { return rows[i].Time.Before(rows[j].Time) })
}
