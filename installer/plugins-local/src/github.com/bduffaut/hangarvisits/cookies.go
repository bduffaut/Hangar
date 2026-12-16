package hangarvisits

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"strings"
)

// Browsers keep one set of cookies for a host name whatever the port. An app with a private https
// address shares the Control Tower's name, so without this it would be handed the visitor's
// Hangar session, and could set one of its own. The guard removes the named cookies from what the
// app receives and from what it sends.
type cookieGuard struct {
	next  http.Handler
	names map[string]bool
}

func newCookieGuard(next http.Handler, names []string) http.Handler {
	set := make(map[string]bool, len(names))
	for _, name := range names {
		set[name] = true
	}
	return &cookieGuard{next: next, names: set}
}

func (g *cookieGuard) ServeHTTP(rw http.ResponseWriter, req *http.Request) {
	kept := make([]string, 0, 8)
	for _, line := range req.Header["Cookie"] {
		for _, pair := range strings.Split(line, ";") {
			pair = strings.TrimSpace(pair)
			if pair != "" && !g.names[cookieName(pair)] {
				kept = append(kept, pair)
			}
		}
	}
	req.Header.Del("Cookie")
	if len(kept) > 0 {
		req.Header.Set("Cookie", strings.Join(kept, "; "))
	}
	g.next.ServeHTTP(&guardedWriter{rw: rw, names: g.names}, req)
}

// cookieName is what comes before the first "=" of a cookie, or of a Set-Cookie header.
func cookieName(pair string) string {
	if at := strings.IndexAny(pair, "=;"); at >= 0 {
		pair = pair[:at]
	}
	return strings.TrimSpace(pair)
}

type guardedWriter struct {
	rw      http.ResponseWriter
	names   map[string]bool
	cleaned bool
}

func (w *guardedWriter) Header() http.Header { return w.rw.Header() }

func (w *guardedWriter) clean() {
	h := w.rw.Header()
	set := h["Set-Cookie"]
	if len(set) == 0 {
		return
	}
	kept := make([]string, 0, len(set))
	for _, cookie := range set {
		if !w.names[cookieName(cookie)] {
			kept = append(kept, cookie)
		}
	}
	h.Del("Set-Cookie")
	for _, cookie := range kept {
		h.Add("Set-Cookie", cookie)
	}
}

func (w *guardedWriter) WriteHeader(status int) {
	w.clean()
	w.cleaned = true
	w.rw.WriteHeader(status)
}

func (w *guardedWriter) Write(p []byte) (int, error) {
	if !w.cleaned {
		w.clean()
		w.cleaned = true
	}
	return w.rw.Write(p)
}

func (w *guardedWriter) Flush() {
	if f, ok := w.rw.(http.Flusher); ok {
		if !w.cleaned {
			w.clean()
			w.cleaned = true
		}
		f.Flush()
	}
}

func (w *guardedWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h, ok := w.rw.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("hangarvisits: %T cannot be hijacked", w.rw)
	}
	return h.Hijack()
}
