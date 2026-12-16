// Package hangarvisits is a Traefik middleware that adds Umami's tracking script to the HTML pages
// of a site Hangar tracks (D59), so its owner changes nothing in their code. Traefik runs it from
// source with Yaegi, so it uses only the standard library.
//
// Only page loads are touched: a GET that asks for HTML, answered 200 with an uncompressed HTML
// page. Everything else (assets, APIs, WebSockets, live streams) passes through untouched.
package hangarvisits

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

// Config is what Hangar writes for each tracked site in its routing file.
type Config struct {
	// WebsiteID is the site's id in Umami.
	WebsiteID string `json:"websiteId,omitempty"`
	// ScriptPath is where the site serves Umami's script, on its own address.
	ScriptPath string `json:"scriptPath,omitempty"`
	// MaxBytes is the largest page changed; a bigger one is sent as it is.
	MaxBytes int `json:"maxBytes,omitempty"`
	// StripCookies turns this into another middleware: it adds no script, and keeps these cookies
	// from the app behind it, both ways (see cookies.go).
	StripCookies []string `json:"stripCookies,omitempty"`
}

// CreateConfig returns the defaults Traefik fills in before reading the routing file.
func CreateConfig() *Config {
	return &Config{ScriptPath: "/_hangar/visits/script.js", MaxBytes: 4 << 20}
}

var (
	uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	pathPattern = regexp.MustCompile(`^/[A-Za-z0-9/_.-]+$`)
	headEnd     = []byte("</head>")
	bodyStart   = []byte("<body")
)

type visits struct {
	next http.Handler
	tag  []byte
	max  int
}

// New makes the middleware for one site. Both values end up inside an HTML attribute, so they are
// checked strictly.
func New(_ context.Context, next http.Handler, config *Config, _ string) (http.Handler, error) {
	if len(config.StripCookies) > 0 {
		return newCookieGuard(next, config.StripCookies), nil
	}
	if !uuidPattern.MatchString(config.WebsiteID) {
		return nil, errors.New("hangarvisits: websiteId must be a lowercase UUID")
	}
	if !pathPattern.MatchString(config.ScriptPath) {
		return nil, errors.New("hangarvisits: scriptPath must be a plain absolute path")
	}
	max := config.MaxBytes
	if max <= 0 {
		max = 4 << 20
	}
	tag := fmt.Sprintf(`<script defer src="%s" data-website-id="%s"></script>`,
		config.ScriptPath, config.WebsiteID)
	return &visits{next: next, tag: []byte(tag), max: max}, nil
}

func (v *visits) ServeHTTP(rw http.ResponseWriter, req *http.Request) {
	if !isPageRequest(req) {
		v.next.ServeHTTP(rw, req)
		return
	}
	// The page is changed on its way through, so the app must send it uncompressed. Only page
	// loads lose compression, and only between the proxy and the app.
	req.Header.Del("Accept-Encoding")
	w := &pageWriter{rw: rw, max: v.max}
	v.next.ServeHTTP(w, req)
	w.finish(v.tag)
}

// isPageRequest is true for a browser loading a page: a GET that accepts HTML, is not a WebSocket,
// and (when the browser says) is for a whole document rather than a script or an image.
func isPageRequest(req *http.Request) bool {
	if req.Method != http.MethodGet || req.Header.Get("Upgrade") != "" {
		return false
	}
	if dest := req.Header.Get("Sec-Fetch-Dest"); dest != "" && dest != "document" {
		return false
	}
	return strings.Contains(req.Header.Get("Accept"), "text/html")
}

// pageWriter holds an HTML page back until it is complete, then sends it with the script added.
// Any other answer is passed on as it comes.
type pageWriter struct {
	rw        http.ResponseWriter
	max       int
	decided   bool
	buffering bool
	status    int
	buf       bytes.Buffer
}

func (w *pageWriter) Header() http.Header { return w.rw.Header() }

func (w *pageWriter) WriteHeader(status int) {
	if w.decided {
		return
	}
	// Informational answers (103 Early Hints) go straight through; the real one follows.
	if status >= 100 && status < 200 {
		w.rw.WriteHeader(status)
		return
	}
	w.decided = true
	w.status = status
	h := w.rw.Header()
	if status == http.StatusOK && isHTML(h.Get("Content-Type")) && isIdentity(h.Get("Content-Encoding")) {
		w.buffering = true
		return
	}
	w.rw.WriteHeader(status)
}

func (w *pageWriter) Write(p []byte) (int, error) {
	if !w.decided {
		w.WriteHeader(http.StatusOK)
	}
	if !w.buffering {
		return w.rw.Write(p)
	}
	if w.buf.Len()+len(p) > w.max {
		// Too big to hold: send what was held and the rest as they are.
		w.buffering = false
		w.rw.WriteHeader(w.status)
		if _, err := w.rw.Write(w.buf.Bytes()); err != nil {
			return 0, err
		}
		w.buf.Reset()
		return w.rw.Write(p)
	}
	return w.buf.Write(p)
}

// Flush waits while a page is held; it is sent whole at the end.
func (w *pageWriter) Flush() {
	if w.buffering {
		return
	}
	if f, ok := w.rw.(http.Flusher); ok {
		f.Flush()
	}
}

func (w *pageWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h, ok := w.rw.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("hangarvisits: %T cannot be hijacked", w.rw)
	}
	return h.Hijack()
}

func (w *pageWriter) finish(tag []byte) {
	if !w.buffering {
		return
	}
	body := inject(w.buf.Bytes(), tag)
	w.rw.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.rw.WriteHeader(w.status)
	_, _ = w.rw.Write(body)
}

// inject puts the tag at the end of the page's head, or before its body when the head is not
// closed. A fragment without either (a partial page loaded by script) is left as it is.
func inject(page, tag []byte) []byte {
	if bytes.Contains(page, tag) {
		return page
	}
	at := indexFold(page, headEnd)
	if at < 0 {
		at = indexFold(page, bodyStart)
	}
	if at < 0 {
		return page
	}
	out := make([]byte, 0, len(page)+len(tag))
	out = append(out, page[:at]...)
	out = append(out, tag...)
	return append(out, page[at:]...)
}

// indexFold finds an ASCII marker in a page, ignoring case.
func indexFold(s, marker []byte) int {
	n := len(marker)
	for i := 0; i+n <= len(s); i++ {
		if s[i] == '<' && bytes.EqualFold(s[i:i+n], marker) {
			return i
		}
	}
	return -1
}

func isHTML(contentType string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(contentType)), "text/html")
}

func isIdentity(encoding string) bool {
	encoding = strings.TrimSpace(encoding)
	return encoding == "" || strings.EqualFold(encoding, "identity")
}
