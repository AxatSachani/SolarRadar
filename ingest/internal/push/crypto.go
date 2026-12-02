// Package push implements Web Push alerts with the standard library only:
// message encryption (RFC 8291, aes128gcm), VAPID authentication (RFC 8292),
// a small subscription store, and a notifier that alerts when the aurora
// verdict at a subscriber's 1° cell crosses their threshold (DECISIONS D-017).
package push

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

// hkdf: RFC 5869 extract + expand (single block suffices: L ≤ 32).
func hkdfExtract(salt, ikm []byte) []byte {
	m := hmac.New(sha256.New, salt)
	m.Write(ikm)
	return m.Sum(nil)
}

func hkdfExpand(prk, info []byte, l int) []byte {
	m := hmac.New(sha256.New, prk)
	m.Write(info)
	m.Write([]byte{1})
	return m.Sum(nil)[:l]
}

const recordSize = 4096

// Encrypt encrypts payload for a subscription (RFC 8291 §3–4, one record).
// p256dh is the UA's uncompressed P-256 public key; auth its 16-byte secret.
// saltOverride and asKey exist for deterministic tests; pass nil normally.
func Encrypt(payload, p256dh, auth []byte, saltOverride []byte, asKey *ecdh.PrivateKey) ([]byte, error) {
	if len(auth) != 16 {
		return nil, errors.New("push: auth secret must be 16 bytes")
	}
	if len(payload) > recordSize-16-1-86 {
		return nil, errors.New("push: payload too large")
	}
	curve := ecdh.P256()
	uaPub, err := curve.NewPublicKey(p256dh)
	if err != nil {
		return nil, fmt.Errorf("push: bad p256dh: %w", err)
	}
	if asKey == nil {
		if asKey, err = curve.GenerateKey(rand.Reader); err != nil {
			return nil, err
		}
	}
	shared, err := asKey.ECDH(uaPub)
	if err != nil {
		return nil, err
	}
	asPub := asKey.PublicKey().Bytes()

	keyInfo := append(append([]byte("WebPush: info\x00"), p256dh...), asPub...)
	ikm := hkdfExpand(hkdfExtract(auth, shared), keyInfo, 32)

	salt := saltOverride
	if salt == nil {
		salt = make([]byte, 16)
		if _, err := io.ReadFull(rand.Reader, salt); err != nil {
			return nil, err
		}
	}
	prk := hkdfExtract(salt, ikm)
	cek := hkdfExpand(prk, []byte("Content-Encoding: aes128gcm\x00"), 16)
	nonce := hkdfExpand(prk, []byte("Content-Encoding: nonce\x00"), 12)

	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	plain := append(append([]byte{}, payload...), 0x02) // last-record delimiter
	ct := gcm.Seal(nil, nonce, plain, nil)

	header := make([]byte, 16+4+1+len(asPub))
	copy(header, salt)
	binary.BigEndian.PutUint32(header[16:], recordSize)
	header[20] = byte(len(asPub))
	copy(header[21:], asPub)
	return append(header, ct...), nil
}

// VAPID holds the application server's ES256 signing key.
type VAPID struct {
	Key     *ecdsa.PrivateKey
	Subject string // contact URI sent to push services (no personal data)
}

// PublicKey is the uncompressed P-256 point, base64url (applicationServerKey).
func (v *VAPID) PublicKey() string {
	pk, _ := v.Key.PublicKey.ECDH()
	return b64.EncodeToString(pk.Bytes())
}

// Header returns the RFC 8292 Authorization header value for an audience
// (scheme://host of the push endpoint).
func (v *VAPID) Header(audience string, now time.Time) (string, error) {
	h := b64.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claims, _ := json.Marshal(map[string]any{"aud": audience, "exp": now.Add(12 * time.Hour).Unix(), "sub": v.Subject})
	signing := h + "." + b64.EncodeToString(claims)
	sum := sha256.Sum256([]byte(signing))
	r, s, err := ecdsa.Sign(rand.Reader, v.Key, sum[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return "vapid t=" + signing + "." + b64.EncodeToString(sig) + ", k=" + v.PublicKey(), nil
}

// verifyJWT checks a VAPID token against the public key (used by tests).
func verifyJWT(token string, pub *ecdsa.PublicKey) bool {
	var dot2 int
	for i := len(token) - 1; i >= 0; i-- {
		if token[i] == '.' {
			dot2 = i
			break
		}
	}
	sig, err := b64.DecodeString(token[dot2+1:])
	if err != nil || len(sig) != 64 {
		return false
	}
	sum := sha256.Sum256([]byte(token[:dot2]))
	return ecdsa.Verify(pub, sum[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:]))
}

// NewVAPID generates a fresh key.
func NewVAPID(subject string) (*VAPID, error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	return &VAPID{Key: k, Subject: subject}, nil
}

// SubjectOK: a VAPID "sub" every push service accepts (RFC 8292 §2.1:
// a mailto: or https: URI; Apple rejects anything else).
func SubjectOK(sub string) bool {
	return (strings.HasPrefix(sub, "mailto:") && len(sub) > 8) || strings.HasPrefix(sub, "https://")
}
