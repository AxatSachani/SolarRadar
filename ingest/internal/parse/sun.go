package parse

import (
	"bytes"
	"fmt"
	"net/http"
	"time"
)

// SunImage is a cached SDO image. Bytes are served by our API, never hot-linked.
type SunImage struct {
	Band        string    `json:"band"`
	Label       string    `json:"label"`
	Description string    `json:"description"`
	Time        time.Time `json:"time"` // upstream Last-Modified
	Bytes       []byte    `json:"-"`
	Size        int       `json:"size"`
}

// SunBands are the SDO channels we serve, in display order.
var SunBands = []struct{ Band, Label, Description string }{
	{"0193", "AIA 193 Å", "Corona and hot flare plasma — coronal holes appear dark"},
	{"0171", "AIA 171 Å", "Quiet corona and coronal loops"},
	{"0304", "AIA 304 Å", "Chromosphere and filaments/prominences"},
	{"HMIIC", "HMI Continuum", "Visible-light surface — sunspots"},
}

var jpegMagic = []byte{0xFF, 0xD8, 0xFF}

// ParseSunImage validates an SDO JPEG and timestamps it from Last-Modified.
func ParseSunImage(band string) func([]byte, http.Header) (Result, error) {
	label, desc := band, ""
	for _, b := range SunBands {
		if b.Band == band {
			label, desc = b.Label, b.Description
		}
	}
	return func(body []byte, h http.Header) (Result, error) {
		if len(body) < 10_000 || !bytes.HasPrefix(body, jpegMagic) {
			return Result{}, fmt.Errorf("sun %s: not a plausible JPEG (%d bytes)", band, len(body))
		}
		t, err := http.ParseTime(h.Get("Last-Modified"))
		if err != nil {
			// Without a trustworthy timestamp we cannot tell users how old the image is.
			return Result{}, fmt.Errorf("sun %s: missing/invalid Last-Modified: %w", band, err)
		}
		img := SunImage{Band: band, Label: label, Description: desc, Time: t.UTC(), Bytes: body, Size: len(body)}
		return Result{Data: img, DataTime: img.Time}, nil
	}
}
