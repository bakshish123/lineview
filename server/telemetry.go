package main

import (
	"encoding/binary"
	"math"
	"sync"
)

const snapshotMagic = 0x3154564c // "LVT1", little-endian

// History keeps the most recent samples in a ring.
type History struct {
	mu       sync.RWMutex
	machines int
	samples  []Sample
	next     int
	full     bool
}

func newHistory(machines, capacity int) *History {
	return &History{machines: machines, samples: make([]Sample, capacity)}
}

func (h *History) Add(s Sample) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.samples[h.next] = s
	h.next = (h.next + 1) % len(h.samples)
	h.full = h.full || h.next == 0
}

func (h *History) ordered() []Sample {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if !h.full {
		return append([]Sample(nil), h.samples[:h.next]...)
	}
	return append(append([]Sample(nil), h.samples[h.next:]...), h.samples[:h.next]...)
}

// Encode writes the history as the browser wants it in memory, so the client can view the
// response as typed arrays without parsing (see web/src/data/snapshot.ts):
//
//	u32 magic, u32 machines, u32 samples, u32 reserved,
//	f64 time[samples], f32 values[machines][metrics][samples], u8 states[machines][samples]
func (h *History) Encode() []byte {
	samples := h.ordered()
	n, series := len(samples), h.machines*metricCount
	valuesAt := 16 + n*8
	statesAt := valuesAt + series*n*4
	buf := make([]byte, statesAt+h.machines*n)
	le := binary.LittleEndian
	le.PutUint32(buf[0:], snapshotMagic)
	le.PutUint32(buf[4:], uint32(h.machines))
	le.PutUint32(buf[8:], uint32(n))
	for i, s := range samples {
		le.PutUint64(buf[16+i*8:], math.Float64bits(float64(s.T)))
		for c, v := range s.Values {
			le.PutUint32(buf[valuesAt+(c*n+i)*4:], math.Float32bits(v))
		}
		for m, state := range s.States {
			buf[statesAt+m*n+i] = state
		}
	}
	return buf
}
