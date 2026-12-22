package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const replayLimit = 500

// Handler serves the API, plus the built frontend when staticDir is set. allowedOrigins
// lets a frontend hosted elsewhere (GitHub Pages) call the API.
func (a *App) Handler(staticDir string, allowedOrigins []string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) })
	mux.Handle("GET /api/bootstrap", compress(http.HandlerFunc(a.bootstrap)))
	mux.Handle("GET /api/telemetry", compress(http.HandlerFunc(a.telemetry)))
	mux.Handle("GET /api/events", compress(http.HandlerFunc(a.events)))
	mux.HandleFunc("POST /api/events/{id}/ack", a.acknowledge)
	mux.HandleFunc("GET /api/stream", a.stream)
	if staticDir != "" {
		mux.Handle("GET /", cacheAssets(compress(http.FileServer(http.Dir(staticDir)))))
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Add("Vary", "Origin")
		if origin := r.Header.Get("Origin"); slices.Contains(allowedOrigins, origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			if r.Method == http.MethodOptions {
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
				w.Header().Set("Access-Control-Max-Age", "86400")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Debug("write response", "error", err)
	}
}

func fail(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func internalError(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() != nil {
		return // The browser scrolled past and cancelled.
	}
	slog.Error("request failed", "path", r.URL.Path, "error", err)
	fail(w, http.StatusInternalServerError, "The server could not read the event log")
}

func (a *App) bootstrap(w http.ResponseWriter, r *http.Request) {
	// LastID first: anything newer is replayed when the stream opens.
	lastID, err := a.store.LastID(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	faults, err := a.store.OpenFaults(r.Context(), "")
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"machines": a.plant, "openFaults": faults, "lastEventId": lastID})
}

func (a *App) telemetry(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(a.history.Encode())
}

func (a *App) events(w http.ResponseWriter, r *http.Request) {
	q, err := parseQuery(r)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	total, rows, err := a.store.Query(r.Context(), q)
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"total": total, "rows": rows})
}

func parseQuery(r *http.Request) (Query, error) {
	v := r.URL.Query()
	list := func(name string) []string {
		return strings.FieldsFunc(v.Get(name), func(c rune) bool { return c == ',' })
	}
	q := Query{Machines: list("machine"), Severities: list("severity"), Text: strings.TrimSpace(v.Get("q")), Sort: "time", Asc: v.Get("dir") == "asc", Limit: 100}
	for _, s := range q.Severities {
		if !slices.Contains(severities, s) {
			return q, fmt.Errorf("unknown severity %q", s)
		}
	}
	if s := v.Get("sort"); s != "" {
		if !slices.Contains([]string{"time", "machine", "severity"}, s) {
			return q, fmt.Errorf("unknown sort %q", s)
		}
		q.Sort = s
	}
	if len(q.Text) > 200 || len(q.Machines) > 100 {
		return q, errors.New("filter is too long")
	}
	number := func(name string, fallback, low, high int) (int, error) {
		s := v.Get(name)
		if s == "" {
			return fallback, nil
		}
		n, err := strconv.Atoi(s)
		if err != nil || n < low || n > high {
			return 0, fmt.Errorf("%s must be a number from %d to %d", name, low, high)
		}
		return n, nil
	}
	var err error
	if q.Offset, err = number("offset", 0, 0, 1<<31-1); err != nil {
		return q, err
	}
	if q.Limit, err = number("limit", 100, 1, 200); err != nil {
		return q, err
	}
	maxID, err := number("maxId", 0, 0, 1<<53)
	q.MaxID = int64(maxID)
	return q, err
}

func (a *App) acknowledge(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "Event id must be a number")
		return
	}
	var body struct{ By, Note string }
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		fail(w, http.StatusBadRequest, "Send a JSON body with by and note")
		return
	}
	body.By, body.Note = strings.TrimSpace(body.By), strings.TrimSpace(body.Note)
	if n := utf8.RuneCountInString(body.By); n == 0 || n > 60 || utf8.RuneCountInString(body.Note) > 280 {
		fail(w, http.StatusUnprocessableEntity, "A name of up to 60 characters is required, and notes can be up to 280")
		return
	}
	e, err := a.store.Acknowledge(r.Context(), id, Ack{By: body.By, Note: body.Note, T: time.Now().UnixMilli()})
	switch {
	case errors.Is(err, ErrNotFound):
		fail(w, http.StatusNotFound, "This event does not exist")
	case errors.Is(err, ErrNotFault):
		fail(w, http.StatusUnprocessableEntity, "Only faults can be acknowledged")
	case errors.Is(err, ErrAlreadyAcked):
		fail(w, http.StatusConflict, "Someone else already acknowledged it")
	case err != nil:
		internalError(w, r, err)
	default:
		a.hub.Broadcast(encodeLog(e, false))
		writeJSON(w, http.StatusOK, e)
	}
}

func (a *App) stream(w http.ResponseWriter, r *http.Request) {
	since := r.Header.Get("Last-Event-ID")
	if since == "" {
		since = r.URL.Query().Get("since")
	}
	// Subscribe before reading the log: an event can then arrive twice, which the client
	// ignores, but never fall between the replay and the live stream.
	ch := a.hub.Subscribe()
	if ch == nil {
		fail(w, http.StatusServiceUnavailable, "Too many live connections")
		return
	}
	defer a.hub.Unsubscribe(ch)

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	out := http.NewResponseController(w)
	send := func(msg []byte) bool {
		out.SetWriteDeadline(time.Now().Add(10 * time.Second))
		if _, err := w.Write(msg); err != nil {
			return false
		}
		return out.Flush() == nil
	}

	if id, err := strconv.ParseInt(since, 10, 64); err == nil {
		missed, err := a.store.Since(r.Context(), id, replayLimit)
		if err != nil {
			slog.Error("replay events", "error", err)
		}
		for _, e := range missed {
			if !send(encodeLog(e, true)) {
				return
			}
		}
	}
	if faults, err := a.store.OpenFaults(r.Context(), ""); err == nil {
		data, _ := json.Marshal(faults)
		if !send(fmt.Appendf(nil, "event: faults\ndata: %s\n\n", data)) {
			return
		}
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case msg, ok := <-ch:
			if !ok || !send(msg) {
				return
			}
		}
	}
}
