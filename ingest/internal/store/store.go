// Package store persists each feed's last good RAW upstream payload so a
// restart serves real data immediately instead of an empty page.
//
// We persist raw bytes (not our normalized structs) and re-run the parser on
// load: the parser stays the single source of truth, and a persisted payload
// is byte-for-byte what NOAA/NASA sent — usable as a test fixture if needed.
// Writes are atomic (write temp file, fsync, rename). See DECISIONS D-002.
package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

type Meta struct {
	FetchedAt    time.Time `json:"fetchedAt"`
	ETag         string    `json:"etag,omitempty"`
	LastModified string    `json:"lastModified,omitempty"`
}

type Store struct{ dir string }

// Upper case is allowed: SDO names a band "HMIIC" (feed id sun_HMIIC). No path
// separators or dots, so an id can never escape DATA_DIR.
var safeID = regexp.MustCompile(`^[A-Za-z0-9_]+$`)

func New(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, fmt.Errorf("store: %w", err)
	}
	return &Store{dir: dir}, nil
}

func (s *Store) paths(id string) (body, meta string, err error) {
	if !safeID.MatchString(id) {
		return "", "", fmt.Errorf("store: invalid feed id %q", id)
	}
	return filepath.Join(s.dir, id+".body"), filepath.Join(s.dir, id+".meta.json"), nil
}

func writeAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer os.Remove(name) // no-op after successful rename
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(name, path)
}

// Save persists a payload and its metadata. Body first, then meta: a crash in
// between leaves the OLD meta pointing at a NEWER body, which errs on the side
// of reporting data as older than it is — never fresher.
func (s *Store) Save(id string, body []byte, m Meta) error {
	bp, mp, err := s.paths(id)
	if err != nil {
		return err
	}
	if err := writeAtomic(bp, body); err != nil {
		return fmt.Errorf("store %s body: %w", id, err)
	}
	mb, _ := json.Marshal(m)
	if err := writeAtomic(mp, mb); err != nil {
		return fmt.Errorf("store %s meta: %w", id, err)
	}
	return nil
}

// ErrNotFound means nothing has been persisted for the feed yet.
var ErrNotFound = errors.New("store: not found")

// Load returns the persisted payload for id.
func (s *Store) Load(id string) ([]byte, Meta, error) {
	var m Meta
	bp, mp, err := s.paths(id)
	if err != nil {
		return nil, m, err
	}
	mb, err := os.ReadFile(mp)
	if errors.Is(err, os.ErrNotExist) {
		return nil, m, ErrNotFound
	} else if err != nil {
		return nil, m, err
	}
	if err := json.Unmarshal(mb, &m); err != nil {
		return nil, m, fmt.Errorf("store %s meta: %w", id, err)
	}
	body, err := os.ReadFile(bp)
	if err != nil {
		return nil, m, fmt.Errorf("store %s body: %w", id, err)
	}
	return body, m, nil
}
