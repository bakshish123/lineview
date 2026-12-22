package main

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
)

// Ack records who picked up a fault.
type Ack struct {
	By   string `json:"by"`
	Note string `json:"note"`
	T    int64  `json:"t"`
}

// Event is one line of the event log.
type Event struct {
	ID        int64  `json:"id"`
	T         int64  `json:"t"`
	MachineID string `json:"machineId"`
	Severity  string `json:"severity"`
	Code      string `json:"code"`
	Message   string `json:"message"`
	Ack       *Ack   `json:"ack"`
}

// Query selects events. Zero values mean "no filter".
type Query struct {
	Machines   []string
	Severities []string
	Text       string
	Sort       string // time, machine or severity
	Asc        bool
	MaxID      int64
	Offset     int
	Limit      int
}

var (
	ErrNotFound     = errors.New("this event does not exist")
	ErrNotFault     = errors.New("only faults can be acknowledged")
	ErrAlreadyAcked = errors.New("someone else already acknowledged this fault")
)

// Store keeps the event log.
type Store interface {
	Append(ctx context.Context, e Event) (Event, error)
	Query(ctx context.Context, q Query) (total int, rows []Event, err error)
	Since(ctx context.Context, id int64, limit int) ([]Event, error)
	Acknowledge(ctx context.Context, id int64, ack Ack) (Event, error)
	// OpenFaults returns unacknowledged faults, for one machine or for all when machineID is empty.
	OpenFaults(ctx context.Context, machineID string) ([]Event, error)
	LastID(ctx context.Context) (int64, error)
	// Seed loads events into an empty store and does nothing otherwise.
	Seed(ctx context.Context, events []Event) error
}

// MemoryStore is used when no DATABASE_URL is set. IDs are 1..n, so events[id-1] is id.
type MemoryStore struct {
	mu     sync.RWMutex
	events []Event
	open   map[int64]struct{}
}

func newMemoryStore() *MemoryStore { return &MemoryStore{open: map[int64]struct{}{}} }

func (s *MemoryStore) Append(_ context.Context, e Event) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.append(e), nil
}

func (s *MemoryStore) append(e Event) Event {
	e.ID = int64(len(s.events) + 1)
	s.events = append(s.events, e)
	if e.Severity == severityFault && e.Ack == nil {
		s.open[e.ID] = struct{}{}
	}
	return e
}

func (s *MemoryStore) Seed(_ context.Context, events []Event) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.events) == 0 {
		for _, e := range events {
			s.append(e)
		}
	}
	return nil
}

func (s *MemoryStore) Query(_ context.Context, q Query) (int, []Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	last := len(s.events)
	if q.MaxID > 0 {
		last = min(last, int(q.MaxID))
	}
	needle := strings.ToLower(q.Text)
	var matched []int
	for i := range s.events[:last] {
		e := &s.events[i]
		if len(q.Machines) > 0 && !slices.Contains(q.Machines, e.MachineID) ||
			len(q.Severities) > 0 && !slices.Contains(q.Severities, e.Severity) ||
			needle != "" && !strings.Contains(strings.ToLower(e.Message), needle) && !strings.Contains(strings.ToLower(e.Code), needle) {
			continue
		}
		matched = append(matched, i)
	}
	if q.Sort != "time" || !q.Asc {
		slices.Reverse(matched) // newest first, also the tie-break for the other sorts
	}
	if q.Sort != "time" {
		slices.SortStableFunc(matched, func(a, b int) int {
			c := 0
			if q.Sort == "machine" {
				c = strings.Compare(s.events[a].MachineID, s.events[b].MachineID)
			} else {
				c = slices.Index(severities, s.events[a].Severity) - slices.Index(severities, s.events[b].Severity)
			}
			if q.Asc {
				return c
			}
			return -c
		})
	}
	rows := []Event{}
	for i := q.Offset; i < min(q.Offset+q.Limit, len(matched)); i++ {
		rows = append(rows, s.events[matched[i]])
	}
	return len(matched), rows, nil
}

func (s *MemoryStore) Since(_ context.Context, id int64, limit int) ([]Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	from := max(min(int(id), len(s.events)), len(s.events)-limit, 0)
	return slices.Clone(s.events[from:]), nil
}

func (s *MemoryStore) Acknowledge(_ context.Context, id int64, ack Ack) (Event, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id < 1 || id > int64(len(s.events)) {
		return Event{}, ErrNotFound
	}
	e := &s.events[id-1]
	if e.Severity != severityFault {
		return Event{}, ErrNotFault
	}
	if e.Ack != nil {
		return Event{}, ErrAlreadyAcked
	}
	e.Ack = &ack
	delete(s.open, id)
	return *e, nil
}

func (s *MemoryStore) OpenFaults(_ context.Context, machineID string) ([]Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	faults := []Event{}
	for id := range s.open {
		if e := s.events[id-1]; machineID == "" || e.MachineID == machineID {
			faults = append(faults, e)
		}
	}
	slices.SortFunc(faults, func(a, b Event) int { return int(b.ID - a.ID) })
	return faults, nil
}

func (s *MemoryStore) LastID(context.Context) (int64, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return int64(len(s.events)), nil
}
