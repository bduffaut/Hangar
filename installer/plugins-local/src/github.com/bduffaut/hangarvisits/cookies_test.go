package hangarvisits

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestKeepsTheSessionFromTheApp(t *testing.T) {
	var seen string
	app := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = r.Header.Get("Cookie")
		w.Header().Add("Set-Cookie", "__Host-hangar_session=planted; Path=/; Secure")
		w.Header().Add("Set-Cookie", "mine=1; Path=/")
		_, _ = w.Write([]byte("ok"))
	})
	config := CreateConfig()
	config.StripCookies = []string{"hangar_session", "__Host-hangar_session"}
	handler, err := New(context.Background(), app, config, "guard")
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "https://machine.ts.net:8401/", nil)
	req.Header.Add("Cookie", "a=1; __Host-hangar_session=secret=x; b=2")
	req.Header.Add("Cookie", "hangar_session=old")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if seen != "a=1; b=2" {
		t.Fatalf("the app saw %q", seen)
	}
	if got := strings.Join(rec.Header().Values("Set-Cookie"), "|"); got != "mine=1; Path=/" {
		t.Fatalf("the browser got %q", got)
	}
}
