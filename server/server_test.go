package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

// stores returns every Store implementation, so each test proves they behave the same.
// Postgres joins in when TEST_DATABASE_URL is set (it is in CI).
func stores(t *testing.T) map[string]Store {
	t.Helper()
	all := map[string]Store{"memory": newMemoryStore()}
	if url := os.Getenv("TEST_DATABASE_URL"); url != "" {
		pg, err := openPostgres(t.Context(), url)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pg.db.Exec(`TRUNCATE events RESTART IDENTITY`); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { pg.db.Close() })
		all["postgres"] = pg
	}
	return all
}

func seedFive(t *testing.T, s Store) {
	t.Helper()
	err := s.Seed(t.Context(), []Event{
		{T: 1, MachineID: "fp-1", Severity: severityInfo, Code: "JOB-START", Message: "Job started"},
		{T: 2, MachineID: "dc-1", Severity: severityFault, Code: "JAM-01", Message: "Sheet jam at infeed"},
		{T: 3, MachineID: "fp-1", Severity: severityWarning, Code: "GLUE-LOW", Message: "Glue tank below 15%"},
		{T: 4, MachineID: "dc-1", Severity: severityInfo, Code: "RESUME", Message: "Machine back to running"},
		{T: 5, MachineID: "ab-1", Severity: severityFault, Code: "SRV-ERR", Message: "Servo axis following error"},
	})
	if err != nil {
		t.Fatal(err)
	}
}

func ids(events []Event) string {
	var out []string
	for _, e := range events {
		out = append(out, fmt.Sprint(e.ID))
	}
	return strings.Join(out, " ")
}

func TestStoreQuery(t *testing.T) {
	cases := []struct {
		name  string
		query Query
		total int
		want  string
	}{
		{"newest first", Query{Sort: "time", Limit: 10}, 5, "5 4 3 2 1"},
		{"oldest first", Query{Sort: "time", Asc: true, Limit: 10}, 5, "1 2 3 4 5"},
		{"page keeps full total", Query{Sort: "time", Offset: 1, Limit: 2}, 5, "4 3"},
		{"past the end", Query{Sort: "time", Offset: 50, Limit: 2}, 5, ""},
		{"pinned to a max id", Query{Sort: "time", MaxID: 3, Limit: 10}, 3, "3 2 1"},
		{"machine and severity", Query{Sort: "time", Machines: []string{"dc-1"}, Severities: []string{severityFault}, Limit: 10}, 1, "2"},
		{"text ignores case", Query{Sort: "time", Text: "SERVO", Limit: 10}, 1, "5"},
		{"text matches code", Query{Sort: "time", Text: "jam-", Limit: 10}, 1, "2"},
		{"percent sign is literal", Query{Sort: "time", Text: "15%", Limit: 10}, 1, "3"},
		{"underscore is literal", Query{Sort: "time", Text: "_", Limit: 10}, 0, ""},
		{"by machine, newest first within", Query{Sort: "machine", Asc: true, Limit: 10}, 5, "5 4 2 3 1"},
		{"worst severity first", Query{Sort: "severity", Limit: 10}, 5, "5 2 3 4 1"},
	}
	for name, store := range stores(t) {
		seedFive(t, store)
		for _, c := range cases {
			t.Run(name+"/"+c.name, func(t *testing.T) {
				total, rows, err := store.Query(t.Context(), c.query)
				if err != nil {
					t.Fatal(err)
				}
				if total != c.total || ids(rows) != c.want {
					t.Errorf("got %d total, ids %q; want %d, %q", total, ids(rows), c.total, c.want)
				}
			})
		}
	}
}

func TestSeedOnlyFillsAnEmptyStore(t *testing.T) {
	for name, store := range stores(t) {
		t.Run(name, func(t *testing.T) {
			seedFive(t, store)
			seedFive(t, store)
			if id, _ := store.LastID(t.Context()); id != 5 {
				t.Errorf("last id = %d, want 5", id)
			}
		})
	}
}

func TestAcknowledgeHasOneWinner(t *testing.T) {
	for name, store := range stores(t) {
		t.Run(name, func(t *testing.T) {
			seedFive(t, store)
			var wg sync.WaitGroup
			results := make(chan error, 20)
			for i := range 20 {
				wg.Go(func() {
					_, err := store.Acknowledge(context.Background(), 2, Ack{By: fmt.Sprint("person ", i), T: 9})
					results <- err
				})
			}
			wg.Wait()
			close(results)
			wins := 0
			for err := range results {
				if err == nil {
					wins++
				} else if err != ErrAlreadyAcked {
					t.Errorf("unexpected error: %v", err)
				}
			}
			if wins != 1 {
				t.Errorf("%d acknowledgements succeeded, want 1", wins)
			}
			if open, _ := store.OpenFaults(t.Context(), ""); ids(open) != "5" {
				t.Errorf("open faults = %q, want 5", ids(open))
			}
			if _, err := store.Acknowledge(t.Context(), 1, Ack{By: "x"}); err != ErrNotFault {
				t.Errorf("acknowledging an info event: %v", err)
			}
			if _, err := store.Acknowledge(t.Context(), 999, Ack{By: "x"}); err != ErrNotFound {
				t.Errorf("acknowledging a missing event: %v", err)
			}
		})
	}
}

func testApp(t *testing.T) (*App, *httptest.Server) {
	t.Helper()
	app, err := newApp(t.Context(), newMemoryStore(), 1, time.Now(), 1000)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(app.Handler("", []string{"https://pages.example"}))
	t.Cleanup(server.Close)
	return app, server
}

func TestTelemetryLayout(t *testing.T) {
	h := newHistory(1, 2)
	for i := range 3 { // One more than fits, to exercise the wrap.
		h.Add(Sample{T: int64(i), Values: []float32{float32(i), 50, 2}, States: []uint8{uint8(i)}})
	}
	buf := h.Encode()
	le := binary.LittleEndian
	if len(buf) != 16+2*8+3*2*4+2 || le.Uint32(buf) != snapshotMagic || le.Uint32(buf[8:]) != 2 {
		t.Fatalf("bad header or size: %d bytes", len(buf))
	}
	if !bytes.Equal(buf[len(buf)-2:], []byte{1, 2}) {
		t.Errorf("states = %v, want the two newest in order", buf[len(buf)-2:])
	}
}

func TestEventsRejectsBadInput(t *testing.T) {
	_, server := testApp(t)
	for _, q := range []string{"limit=0", "limit=5000", "offset=-1", "sort=message", "severity=loud", "maxId=x"} {
		res, err := http.Get(server.URL + "/api/events?" + q)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400", q, res.StatusCode)
		}
	}
}

func TestCompressesPagesButNotTheStream(t *testing.T) {
	_, server := testApp(t)
	client := &http.Client{Transport: &http.Transport{DisableCompression: true}}
	for path, want := range map[string]string{"/api/telemetry": "gzip", "/api/events": "gzip", "/api/stream": "", "/api/events?limit=0": ""} {
		req, _ := http.NewRequest(http.MethodGet, server.URL+path, nil)
		req.Header.Set("Accept-Encoding", "gzip")
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if got := res.Header.Get("Content-Encoding"); got != want {
			t.Errorf("%s: encoding %q, want %q", path, got, want)
		}
	}
}

func TestCORSOnlyForAllowedOrigins(t *testing.T) {
	_, server := testApp(t)
	for origin, want := range map[string]string{"https://pages.example": "https://pages.example", "https://evil.example": ""} {
		req, _ := http.NewRequest(http.MethodGet, server.URL+"/healthz", nil)
		req.Header.Set("Origin", origin)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if got := res.Header.Get("Access-Control-Allow-Origin"); got != want {
			t.Errorf("%s: allow-origin %q, want %q", origin, got, want)
		}
	}
}

func TestStreamReplaysMissedEventsThenGoesLive(t *testing.T) {
	app, server := testApp(t)
	last, _ := app.store.LastID(t.Context())
	fault, _ := app.store.Append(t.Context(), Event{T: 1, MachineID: "fp-1", Severity: severityFault, Code: "JAM-01", Message: "Sheet jam"})

	req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, server.URL+"/api/stream?since=0", nil)
	req.Header.Set("Last-Event-ID", fmt.Sprint(last)) // Must win over ?since.
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	lines := bufio.NewScanner(res.Body)
	next := func(prefix string) string {
		t.Helper()
		for lines.Scan() {
			if rest, ok := strings.CutPrefix(lines.Text(), prefix); ok {
				return rest
			}
		}
		t.Fatalf("stream ended before %q", prefix)
		return ""
	}
	if got := next("id: "); got != fmt.Sprint(fault.ID) {
		t.Fatalf("first replayed id = %s, want %d", got, fault.ID)
	}
	next("event: faults")

	ackRes, err := http.Post(fmt.Sprintf("%s/api/events/%d/ack", server.URL, fault.ID), "application/json", strings.NewReader(`{"by":"Ana","note":"On it"}`))
	if err != nil {
		t.Fatal(err)
	}
	ackRes.Body.Close()
	next("event: log")
	var e Event
	if err := json.Unmarshal([]byte(next("data: ")), &e); err != nil || e.Ack == nil || e.Ack.By != "Ana" {
		t.Errorf("acknowledgement was not broadcast: %+v, %v", e, err)
	}
}

func TestHubDropsSlowClients(t *testing.T) {
	hub := newHub(2)
	slow, fast := hub.Subscribe(), hub.Subscribe()
	if hub.Subscribe() != nil {
		t.Error("hub accepted more clients than its limit")
	}
	for range cap(slow) + 1 {
		hub.Broadcast([]byte("x"))
		<-fast
	}
	received := 0
	for range slow {
		received++
	}
	if received != cap(slow) {
		t.Errorf("slow client got %d messages before being closed, want %d", received, cap(slow))
	}
	hub.Unsubscribe(slow) // Closing twice must not panic.
}

func TestFaultsClearWhenTheMachineRecovers(t *testing.T) {
	app, _ := testApp(t)
	sim := app.sim
	i := 0
	sim.sims[i] = machineSim{state: stateRunning, failingIn: 0.1, speed: 100}
	step := func(after int64) {
		sample, events := sim.Step(sim.last + after)
		if err := app.record(t.Context(), sample.T, events); err != nil {
			t.Fatal(err)
		}
	}
	id := app.plant[i].ID
	step(1000)
	if open, _ := app.store.OpenFaults(t.Context(), id); len(open) != 1 {
		t.Fatalf("%d open faults after the machine tripped, want 1", len(open))
	}
	sim.sims[i].remaining = 0.1
	step(1000)
	if open, _ := app.store.OpenFaults(t.Context(), id); len(open) != 0 {
		t.Errorf("fault still open after recovery")
	}
}
