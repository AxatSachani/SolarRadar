package push

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/binary"
	"strings"
	"testing"
	"time"
)

// decrypt is the user-agent side of RFC 8291, written independently from the
// RFC text to check Encrypt end to end.
func decrypt(t *testing.T, body []byte, ua *ecdh.PrivateKey, auth []byte) []byte {
	t.Helper()
	salt := body[:16]
	rs := binary.BigEndian.Uint32(body[16:20])
	idlen := int(body[20])
	asPubBytes := body[21 : 21+idlen]
	ct := body[21+idlen:]
	if rs != 4096 || idlen != 65 {
		t.Fatalf("header rs=%d idlen=%d", rs, idlen)
	}
	asPub, err := ecdh.P256().NewPublicKey(asPubBytes)
	if err != nil {
		t.Fatal(err)
	}
	shared, _ := ua.ECDH(asPub)
	info := []byte("WebPush: info\x00")
	info = append(info, ua.PublicKey().Bytes()...)
	info = append(info, asPubBytes...)
	ikm := hkdfExpand(hkdfExtract(auth, shared), info, 32)
	prk := hkdfExtract(salt, ikm)
	cek := hkdfExpand(prk, []byte("Content-Encoding: aes128gcm\x00"), 16)
	nonce := hkdfExpand(prk, []byte("Content-Encoding: nonce\x00"), 12)
	blk, _ := aes.NewCipher(cek)
	gcm, _ := cipher.NewGCM(blk)
	pt, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		t.Fatalf("decrypt: %v", err)
	}
	if pt[len(pt)-1] != 0x02 {
		t.Fatalf("missing last-record delimiter")
	}
	return pt[:len(pt)-1]
}

func TestEncryptRoundTrip(t *testing.T) {
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	msg := []byte(`{"title":"Aurora possible now","body":"35% overhead"}`)
	body, err := Encrypt(msg, ua.PublicKey().Bytes(), auth, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := decrypt(t, body, ua, auth); !bytes.Equal(got, msg) {
		t.Fatalf("got %q", got)
	}
	// Two encryptions of the same message differ (fresh salt and key).
	body2, _ := Encrypt(msg, ua.PublicKey().Bytes(), auth, nil, nil)
	if bytes.Equal(body, body2) {
		t.Errorf("ciphertexts must differ")
	}
	if _, err := Encrypt(msg, []byte("bad"), auth, nil, nil); err == nil {
		t.Errorf("bad key accepted")
	}
	if _, err := Encrypt(make([]byte, 5000), ua.PublicKey().Bytes(), auth, nil, nil); err == nil {
		t.Errorf("oversized payload accepted")
	}
}

func TestVAPIDHeader(t *testing.T) {
	v, _ := NewVAPID("https://aurora.example.org")
	h, err := v.Header("https://fcm.googleapis.com", time.Unix(1_800_000_000, 0))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(h, "vapid t=") || !strings.Contains(h, ", k="+v.PublicKey()) {
		t.Fatalf("header %q", h)
	}
	tok := strings.TrimPrefix(strings.Split(h, ", k=")[0], "vapid t=")
	if !verifyJWT(tok, &v.Key.PublicKey) {
		t.Errorf("JWT signature does not verify")
	}
	if verifyJWT(tok[:len(tok)-3]+"AAA", &v.Key.PublicKey) {
		t.Errorf("tampered JWT verified")
	}
	if len(v.PublicKey()) != 87 { // 65 bytes base64url, no padding
		t.Errorf("public key length %d", len(v.PublicKey()))
	}
}

func TestSubjectOK(t *testing.T) {
	for sub, want := range map[string]bool{"mailto:ops@example.org": true, "https://aurora.example.org": true, "http://localhost:3003": false, "mailto:": false, "": false} {
		if SubjectOK(sub) != want {
			t.Errorf("%q: got %v", sub, !want)
		}
	}
}
