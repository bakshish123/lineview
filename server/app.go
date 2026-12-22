package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"
)

const (
	tickEvery      = 250 * time.Millisecond
	historySeconds = 1800
)

// App ties the simulator, the event log and the live streams together.
type App struct {
	plant   []Machine
	sim     *Simulator
	history *History
	store   Store
	hub     *Hub
}

func newApp(ctx context.Context, store Store, seed uint64, now time.Time, logSize int) (*App, error) {
	plant := newPlant()
	start := now.Add(-historySeconds * time.Second).UnixMilli()
	a := &App{plant: plant, sim: newSimulator(plant, seed, start), history: newHistory(len(plant), historySeconds), store: store, hub: newHub(500)}
	if err := store.Seed(ctx, pastEvents(plant, seed, start, logSize)); err != nil {
		return nil, fmt.Errorf("seed event log: %w", err)
	}
	// Faults left open by a previous run belong to a plant state that no longer exists.
	if err := a.clearFaults(ctx, "", now.UnixMilli()); err != nil {
		return nil, err
	}
	for s := int64(1); s <= historySeconds; s++ {
		sample, events := a.sim.Step(start + s*1000)
		a.history.Add(sample)
		if err := a.record(ctx, sample.T, events); err != nil {
			return nil, err
		}
	}
	return a, nil
}

// Run advances the plant in real time until ctx ends.
func (a *App) Run(ctx context.Context) {
	ticker := time.NewTicker(tickEvery)
	defer ticker.Stop()
	for n := 1; ; n++ {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			sample, events := a.sim.Step(now.UnixMilli())
			if n%int(time.Second/tickEvery) == 0 {
				a.history.Add(sample)
			}
			a.hub.Broadcast(encodeTick(sample))
			if err := a.record(ctx, sample.T, events); err != nil && ctx.Err() == nil {
				slog.Error("record events", "error", err)
			}
		}
	}
}

func (a *App) record(ctx context.Context, t int64, events []simEvent) error {
	for _, e := range events {
		id := a.plant[e.machine].ID
		if e.clearsAnyFault {
			if err := a.clearFaults(ctx, id, t); err != nil {
				return err
			}
		}
		saved, err := a.store.Append(ctx, Event{T: t, MachineID: id, Severity: e.severity, Code: e.code, Message: e.message})
		if err != nil {
			return err
		}
		a.hub.Broadcast(encodeLog(saved, true))
	}
	return nil
}

func (a *App) clearFaults(ctx context.Context, machineID string, t int64) error {
	open, err := a.store.OpenFaults(ctx, machineID)
	if err != nil {
		return err
	}
	for _, e := range open {
		// ErrAlreadyAcked just means an operator got there first.
		if updated, err := a.store.Acknowledge(ctx, e.ID, Ack{By: "Shift crew", Note: "Cleared at the machine", T: t}); err == nil {
			a.hub.Broadcast(encodeLog(updated, false))
		} else if err != ErrAlreadyAcked {
			return err
		}
	}
	return nil
}

// encodeTick writes {"t":..,"v":[..],"s":"0120.."} with just enough precision to draw.
func encodeTick(s Sample) []byte {
	var b strings.Builder
	fmt.Fprintf(&b, "event: tick\ndata: {\"t\":%d,\"v\":[", s.T)
	for i, v := range s.Values {
		if i > 0 {
			b.WriteByte(',')
		}
		if i%metricCount == 0 {
			fmt.Fprintf(&b, "%.0f", v)
		} else {
			fmt.Fprintf(&b, "%.2f", v)
		}
	}
	b.WriteString(`],"s":"`)
	for _, state := range s.States {
		b.WriteByte('0' + state)
	}
	b.WriteString("\"}\n\n")
	return []byte(b.String())
}

// encodeLog sets an SSE id only for new events, so Last-Event-ID never moves backwards.
func encodeLog(e Event, isNew bool) []byte {
	data, _ := json.Marshal(e)
	if isNew {
		return fmt.Appendf(nil, "id: %d\nevent: log\ndata: %s\n\n", e.ID, data)
	}
	return fmt.Appendf(nil, "event: log\ndata: %s\n\n", data)
}
