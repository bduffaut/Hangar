package hangarvisits

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

const site = "0b6f3c1e-8a2d-4c5b-9e7f-1a2b3c4d5e6f"
const tag = `<script defer src="/_hangar/visits/script.js" data-website-id="` + site + `"></script>`

func serve(t *testing.T, app http.HandlerFunc, prepare func(*http.Request)) *httptest.ResponseRecorder {
	t.Helper()
	config := CreateConfig()
	config.WebsiteID = site
	config.MaxBytes = 1024
	handler, err := New(context.Background(), app, config, "test")
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "https://blog.example.com/", nil)
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	req.Header.Set("Accept-Encoding", "gzip, br")
	if prepare != nil {
		prepare(req)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func html(body string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Accept-Encoding") != "" {
			w.Header().Set("Content-Encoding", "gzip")
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Length", "1")
		_, _ = w.Write([]byte(body))
	}
}

func TestAddsTheScriptToAPage(t *testing.T) {
	rec := serve(t, html("<html><HEAD><title>x</title></HEAD><body>hi</body></html>"), nil)
	want := "<html><HEAD><title>x</title>" + tag + "</HEAD><body>hi</body></html>"
	if rec.Body.String() != want {
		t.Fatalf("got %q", rec.Body.String())
	}
	if rec.Header().Get("Content-Length") != strconv.Itoa(len(want)) {
		t.Fatalf("content length %q", rec.Header().Get("Content-Length"))
	}
}

func TestFallsBackToTheBodyAndLeavesFragments(t *testing.T) {
	rec := serve(t, html("<p>no head</p><body>x</body>"), nil)
	if !strings.Contains(rec.Body.String(), tag+"<body>") {
		t.Fatalf("got %q", rec.Body.String())
	}
	rec = serve(t, html("<li>a fragment</li>"), nil)
	if rec.Body.String() != "<li>a fragment</li>" {
		t.Fatalf("got %q", rec.Body.String())
	}
}

func TestLeavesEverythingElseAlone(t *testing.T) {
	page := "<html><head></head></html>"
	cases := map[string]func(*http.Request){
		"an asset":    func(r *http.Request) { r.Header.Set("Accept", "*/*") },
		"an iframe":   func(r *http.Request) { r.Header.Set("Sec-Fetch-Dest", "iframe") },
		"a post":      func(r *http.Request) { r.Method = http.MethodPost },
		"a websocket": func(r *http.Request) { r.Header.Set("Upgrade", "websocket") },
	}
	for name, prepare := range cases {
		rec := serve(t, func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(page))
		}, prepare)
		if rec.Body.String() != page {
			t.Fatalf("%s: got %q", name, rec.Body.String())
		}
	}
	rec := serve(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(page))
	}, nil)
	if rec.Code != http.StatusNotFound || rec.Body.String() != page {
		t.Fatalf("404: %d %q", rec.Code, rec.Body.String())
	}
}

func TestAsksForAnUncompressedPage(t *testing.T) {
	rec := serve(t, html("<head></head>"), nil)
	if rec.Header().Get("Content-Encoding") != "" || !strings.Contains(rec.Body.String(), tag) {
		t.Fatalf("got %q, %q", rec.Header().Get("Content-Encoding"), rec.Body.String())
	}
}

func TestSendsABigPageAsItIs(t *testing.T) {
	big := "<head></head>" + strings.Repeat("x", 2000)
	rec := serve(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(big[:1000]))
		_, _ = w.Write([]byte(big[1000:]))
	}, nil)
	if rec.Body.String() != big {
		t.Fatalf("got %d bytes", rec.Body.Len())
	}
}

func TestRefusesUnsafeSettings(t *testing.T) {
	for _, c := range []Config{
		{WebsiteID: `x" onload="alert(1)`, ScriptPath: "/s.js"},
		{WebsiteID: site, ScriptPath: `/s.js"><script>`},
	} {
		config := c
		if _, err := New(context.Background(), http.NotFoundHandler(), &config, "x"); err == nil {
			t.Fatalf("accepted %+v", c)
		}
	}
}
