package main

import (
	"math"
	"math/rand/v2"
)

const (
	metricCount = 3 // speed, temperature, vibration

	stateRunning = 0
	stateSetup   = 1
	stateStopped = 2
	stateFault   = 3
)

// Sample is one reading of the whole plant. Values are machine-major:
// [m0.speed, m0.temperature, m0.vibration, m1.speed, ...].
type Sample struct {
	T      int64
	Values []float32
	States []uint8
}

type machineSim struct {
	state     uint8
	remaining float64 // seconds left in a non-running state
	failingIn float64 // seconds until a developing fault trips; vibration climbs meanwhile
	speed     float64
	temp      float64
	vibration float64
}

// simEvent is something that happened during a step. clearsAnyFault means the machine recovered
// from a fault, so any open fault on it can be closed.
type simEvent struct {
	machine        int
	severity       string
	code, message  string
	clearsAnyFault bool
}

// Simulator models the plant. It is not safe for concurrent use.
type Simulator struct {
	plant []Machine
	sims  []machineSim
	rng   *rand.Rand
	last  int64
}

func newSimulator(plant []Machine, seed uint64, start int64) *Simulator {
	s := &Simulator{plant: plant, sims: make([]machineSim, len(plant)), rng: rand.New(rand.NewPCG(seed, seed)), last: start}
	for i, m := range plant {
		s.sims[i] = machineSim{speed: m.RatedSpeed * 0.9, temp: 58, vibration: 2.2}
	}
	return s
}

// Step advances the plant to t (Unix milliseconds).
func (s *Simulator) Step(t int64) (Sample, []simEvent) {
	dt := math.Min(5, math.Max(0, float64(t-s.last)/1000))
	s.last = t
	out := Sample{T: t, Values: make([]float32, len(s.plant)*metricCount), States: make([]uint8, len(s.plant))}
	var events []simEvent
	for i := range s.sims {
		m := &s.sims[i]
		if e := s.transition(m, i, dt); e != nil {
			events = append(events, *e)
		}
		rated := s.plant[i].RatedSpeed
		jitter := s.rng.Float64() - 0.5

		target, tau := 0.0, 6.0
		switch m.state {
		case stateRunning:
			target = 0.92
		case stateSetup:
			target = 0.12
		case stateFault:
			tau = 1.5
		}
		m.speed += (rated*target - m.speed) * (1 - math.Exp(-dt/tau))
		ratio := m.speed / rated
		failing := 0.0
		if m.failingIn > 0 {
			failing = 1 - m.failingIn/40
		}
		m.temp += (26 + 36*ratio + 14*failing - m.temp) * (1 - math.Exp(-dt/45))
		m.vibration += (0.3 + 2*ratio + 5*failing*failing - m.vibration) * (1 - math.Exp(-dt/2))

		if ratio > 0.01 {
			out.Values[i*metricCount] = float32(m.speed * (1 + jitter*0.03))
		}
		out.Values[i*metricCount+1] = float32(m.temp + jitter*0.4)
		out.Values[i*metricCount+2] = float32(math.Max(0, m.vibration*(1+(s.rng.Float64()-0.5)*0.22)))
		out.States[i] = m.state
	}
	return out, events
}

func (s *Simulator) transition(m *machineSim, i int, dt float64) *simEvent {
	if m.state != stateRunning {
		if m.remaining -= dt; m.remaining > 0 {
			return nil
		}
		wasFault := m.state == stateFault
		m.state = stateRunning
		e := s.event(i, severityInfo, 3)
		e.clearsAnyFault = wasFault
		return e
	}
	if m.failingIn > 0 {
		if m.failingIn -= dt; m.failingIn > 0 {
			return nil
		}
		m.failingIn, m.state, m.remaining = 0, stateFault, 90+s.rng.Float64()*240
		return s.event(i, severityFault, s.rng.IntN(len(templates[severityFault])))
	}
	if dt == 0 {
		return nil
	}
	// Chance per second: 1/2200 to start failing, 1/1000 for a setup, 1/2500 for a stop.
	switch roll := s.rng.Float64() / dt; {
	case roll < 1.0/2200:
		m.failingIn = 40
		return s.event(i, severityWarning, s.rng.IntN(2))
	case roll < 1.0/2200+1.0/1000:
		m.state, m.remaining = stateSetup, 60+s.rng.Float64()*150
		return s.event(i, severityInfo, 2)
	case roll < 1.0/2200+1.0/1000+1.0/2500:
		m.state, m.remaining = stateStopped, 60+s.rng.Float64()*200
		return s.event(i, severityInfo, 4)
	}
	return nil
}

func (s *Simulator) event(machine int, severity string, which int) *simEvent {
	t := templates[severity][which]
	return &simEvent{machine: machine, severity: severity, code: t.code, message: t.message}
}

// pastEvents invents a log of n events ending at until, about eight seconds apart.
func pastEvents(plant []Machine, seed uint64, until int64, n int) []Event {
	rng := rand.New(rand.NewPCG(seed, 99))
	events := make([]Event, n)
	t := until - int64(n)*8000
	for i := range events {
		t += int64(rng.Float64() * 16000)
		severity := severityInfo
		if roll := rng.Float64(); roll < 0.06 {
			severity = severityFault
		} else if roll < 0.28 {
			severity = severityWarning
		}
		tpl := templates[severity][rng.IntN(len(templates[severity]))]
		e := Event{T: min(t, until), MachineID: plant[rng.IntN(len(plant))].ID, Severity: severity, Code: tpl.code, Message: tpl.message}
		if severity == severityFault {
			e.Ack = &Ack{By: "Shift crew", Note: "Cleared at the machine", T: e.T + 180_000}
		}
		events[i] = e
	}
	return events
}
