import { PLANT, TEMPLATES } from './plant';
import {
  METRIC_COUNT,
  SEVERITIES,
  type AckInput,
  type Bootstrap,
  type EventPage,
  type EventQuery,
  type LogEvent,
  type Severity,
  type Snapshot,
  type Tick,
} from './types';

/** Small seeded PRNG so a given seed always produces the same plant history. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let z = Math.imul(a ^ (a >>> 15), 1 | a);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

const RUNNING = 0;
const SETUP = 1;
const STOPPED = 2;
const FAULT = 3;

interface MachineSim {
  state: number;
  /** Seconds left before leaving a non-running state. */
  remaining: number;
  /** Seconds until a developing fault trips; vibration climbs while this counts down. */
  failingIn: number;
  speed: number;
  temperature: number;
  vibration: number;
  openFault: LogEvent | null;
}

export type DemoBootstrap = Omit<Bootstrap, 'history'> & { snapshot: Snapshot };

export interface EngineOptions {
  seed?: number;
  now?: number;
  historySeconds?: number;
  pastEvents?: number;
}

/**
 * Simulated plant. Runs in a worker for the in-browser demo; the Go server has its own
 * implementation of the same model.
 */
export class DemoEngine {
  readonly machines = PLANT;
  private readonly random: () => number;
  private readonly sims: MachineSim[];
  private readonly log: LogEvent[] = [];
  private readonly emitted: LogEvent[] = [];
  private readonly history: { t: number[]; values: Float32Array[]; states: Uint8Array[] } = {
    t: [],
    values: [],
    states: [],
  };
  private lastStep: number;
  /** Last filter+sort result, reused while the reader scrolls through one query. */
  private cached: { key: string; rows: LogEvent[] } | null = null;

  constructor({ seed = 7, now = Date.now(), historySeconds = 1800, pastEvents = 100_000 }: EngineOptions = {}) {
    this.random = mulberry32(seed);
    this.sims = PLANT.map((machine) => ({
      state: RUNNING,
      remaining: 0,
      failingIn: 0,
      speed: machine.ratedSpeed * 0.9,
      temperature: 58,
      vibration: 2.2,
      openFault: null,
    }));
    const start = now - historySeconds * 1000;
    this.seedLog(start, pastEvents);
    this.lastStep = start;
    for (let s = 1; s <= historySeconds; s++) {
      const tick = this.step(start + s * 1000);
      this.history.t.push(tick.t);
      this.history.values.push(tick.values as Float32Array);
      this.history.states.push(tick.states as Uint8Array);
    }
    this.emitted.length = 0;
  }

  bootstrap(): DemoBootstrap {
    const samples = this.history.t.length;
    const machines = PLANT.length;
    const values = new Float32Array(machines * METRIC_COUNT * samples);
    const states = new Uint8Array(machines * samples);
    for (let i = 0; i < samples; i++) {
      for (let c = 0; c < machines * METRIC_COUNT; c++) values[c * samples + i] = this.history.values[i]![c]!;
      for (let m = 0; m < machines; m++) states[m * samples + i] = this.history.states[i]![m]!;
    }
    return {
      machines: PLANT,
      snapshot: { machines, t: Float64Array.from(this.history.t), values, states },
      openFaults: this.sims.flatMap((s) => (s.openFault && !s.openFault.ack ? [s.openFault] : [])),
      lastEventId: this.log.length,
    };
  }

  /** Advances the simulation to `t` and returns the new sample. */
  step(t: number): Tick {
    const dt = Math.min(5, Math.max(0, (t - this.lastStep) / 1000));
    this.lastStep = t;
    const values = new Float32Array(PLANT.length * METRIC_COUNT);
    const states = new Uint8Array(PLANT.length);
    PLANT.forEach((machine, m) => {
      const sim = this.sims[m]!;
      this.transition(sim, m, t, dt);
      const jitter = this.random() - 0.5;
      const target = sim.state === RUNNING ? 0.92 : sim.state === SETUP ? 0.12 : 0;
      const ease = 1 - Math.exp(-dt / (sim.state === FAULT ? 1.5 : 6));
      sim.speed += (machine.ratedSpeed * target - sim.speed) * ease;
      const ratio = sim.speed / machine.ratedSpeed;
      const failing = sim.failingIn > 0 ? 1 - sim.failingIn / 40 : 0;
      sim.temperature += (26 + 36 * ratio + 14 * failing - sim.temperature) * (1 - Math.exp(-dt / 45));
      sim.vibration += (0.3 + 2 * ratio + 5 * failing * failing - sim.vibration) * (1 - Math.exp(-dt / 2));
      values[m * METRIC_COUNT] = ratio > 0.01 ? sim.speed * (1 + jitter * 0.03) : 0;
      values[m * METRIC_COUNT + 1] = sim.temperature + jitter * 0.4;
      values[m * METRIC_COUNT + 2] = Math.max(0, sim.vibration * (1 + (this.random() - 0.5) * 0.22));
      states[m] = sim.state;
    });
    return { t, values, states };
  }

  /** Events created or changed since the last call. */
  drain(): LogEvent[] {
    return this.emitted.splice(0);
  }

  query(query: EventQuery, offset: number, limit: number): EventPage {
    const key = JSON.stringify(query);
    if (this.cached?.key !== key) this.cached = { key, rows: this.select(query) };
    const { rows } = this.cached;
    return { total: rows.length, rows: rows.slice(offset, offset + limit) };
  }

  acknowledge(id: number, input: AckInput, t = Date.now()): LogEvent {
    const event = this.log[id - 1];
    if (!event) throw new Error('This event no longer exists');
    if (event.severity !== 'fault') throw new Error('Only faults can be acknowledged');
    if (event.ack) throw new Error(`Already acknowledged by ${event.ack.by}`);
    return this.setAck(event, { ...input, t });
  }

  private select({ machines, severities, text, sort, dir, maxId }: EventQuery): LogEvent[] {
    const needle = text.trim().toLowerCase();
    const machineSet = new Set(machines);
    const severitySet = new Set(severities);
    const rows = this.log.filter(
      (e) =>
        e.id <= maxId &&
        (!machineSet.size || machineSet.has(e.machineId)) &&
        (!severitySet.size || severitySet.has(e.severity)) &&
        (!needle || e.message.toLowerCase().includes(needle) || e.code.toLowerCase().includes(needle)),
    );
    const sign = dir === 'asc' ? 1 : -1;
    // The log is already in id order, so ties fall back to newest first via the id.
    if (sort === 'time') return sign === 1 ? rows : rows.reverse();
    const rank: (e: LogEvent) => string | number =
      sort === 'machine' ? (e) => e.machineId : (e) => SEVERITIES.indexOf(e.severity);
    return rows.sort((a, b) => {
      const x = rank(a);
      const y = rank(b);
      return x < y ? -sign : x > y ? sign : b.id - a.id;
    });
  }

  private transition(sim: MachineSim, m: number, t: number, dt: number): void {
    if (sim.state !== RUNNING) {
      sim.remaining -= dt;
      if (sim.remaining > 0) return;
      if (sim.state === FAULT && sim.openFault) {
        if (!sim.openFault.ack) this.setAck(sim.openFault, { by: 'Shift crew', note: 'Cleared at the machine', t });
        sim.openFault = null;
      }
      sim.state = RUNNING;
      this.record(m, t, 'info', 3);
      return;
    }
    if (sim.failingIn > 0) {
      sim.failingIn -= dt;
      if (sim.failingIn > 0) return;
      sim.failingIn = 0;
      sim.state = FAULT;
      sim.remaining = 90 + this.random() * 240;
      sim.openFault = this.record(m, t, 'fault');
      return;
    }
    const roll = this.random() / Math.max(dt, 1e-6);
    if (roll < 1 / 2200) {
      sim.failingIn = 40;
      this.record(m, t, 'warning', this.random() < 0.6 ? 0 : 1);
    } else if (roll < 1 / 2200 + 1 / 1000) {
      sim.state = SETUP;
      sim.remaining = 60 + this.random() * 150;
      this.record(m, t, 'info', 2);
    } else if (roll < 1 / 2200 + 1 / 1000 + 1 / 2500) {
      sim.state = STOPPED;
      sim.remaining = 60 + this.random() * 200;
      this.record(m, t, 'info', 4);
    }
  }

  private record(m: number, t: number, severity: Severity, template?: number): LogEvent {
    const options = TEMPLATES[severity];
    const { code, message } = options[template ?? Math.floor(this.random() * options.length)]!;
    const event: LogEvent = {
      id: this.log.length + 1,
      t,
      machineId: PLANT[m]!.id,
      severity,
      code,
      message,
      ack: null,
    };
    this.log.push(event);
    this.emitted.push(event);
    return event;
  }

  private setAck(event: LogEvent, ack: NonNullable<LogEvent['ack']>): LogEvent {
    const updated = { ...event, ack };
    this.log[event.id - 1] = updated;
    const sim = this.sims.find((s) => s.openFault?.id === event.id);
    if (sim) sim.openFault = updated;
    this.emitted.push(updated);
    this.cached = null;
    return updated;
  }

  /** Older log entries, spaced roughly eight seconds apart and ending where the history begins. */
  private seedLog(until: number, count: number): void {
    let t = until - count * 8000;
    for (let i = 0; i < count; i++) {
      t += 16000 * this.random();
      const roll = this.random();
      const severity: Severity = roll < 0.06 ? 'fault' : roll < 0.28 ? 'warning' : 'info';
      const event = this.record(Math.floor(this.random() * PLANT.length), Math.min(t, until), severity);
      if (severity === 'fault') event.ack = { by: 'Shift crew', note: 'Cleared at the machine', t: event.t + 180_000 };
    }
  }
}
