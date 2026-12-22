import { Signal } from '../lib/emitter';
import { TelemetryBuffer } from './telemetryBuffer';
import {
  METRICS,
  STATES,
  type AckInput,
  type DataSource,
  type EventPage,
  type EventQuery,
  type LogEvent,
  type Machine,
  type MachineState,
  type Metric,
  type Snapshot,
  type StreamStatus,
  type Tick,
} from './types';

/** 30 minutes of history at 1 Hz, plus 30 minutes of live samples at 4 Hz. */
const CAPACITY = 1800 + 30 * 60 * 4;

export interface Reading {
  state: MachineState;
  values: Record<Metric, number>;
}

/**
 * Owns live data for the page, outside React.
 *
 * Canvases read `buffer` directly and redraw on `onTick` (4 times a second). React only
 * sees `readings`, republished once a second, so a tick never re-renders the tree.
 */
export class PlantClient {
  readonly buffer: TelemetryBuffer;
  readonly machines: Machine[];
  readonly status = new Signal<StreamStatus>('connecting');
  readonly readings: Signal<Reading[]>;
  readonly openFaults: Signal<LogEvent[]>;
  readonly lastEventId: Signal<number>;
  /** Bumped when an event that may already be on screen changes. */
  readonly lastUpdate = new Signal<LogEvent | null>(null);
  readonly paused = new Signal(false);
  /** Time under the pointer, shared so every chart shows the same instant. */
  readonly cursor = new Signal<number | null>(null);

  private readonly tickListeners = new Set<() => void>();
  private readonly byId: Map<string, number>;
  readonly historyError = new Signal<string | null>(null);
  /** Ticks received before history, replayed on top of it. Null once history is in. */
  private early: Tick[] | null = [];
  private lastPublish = 0;
  private pausedAt = 0;
  private stop: (() => void) | null = null;

  /** Resolves once there is something to show: the first live tick or the history, whichever is sooner. */
  static async open(source: DataSource): Promise<PlantClient> {
    const boot = await source.bootstrap();
    const buffer = new TelemetryBuffer(boot.machines.length, CAPACITY);
    const client = new PlantClient(source, boot.machines, buffer, boot.openFaults, boot.lastEventId);
    client.start();
    const loaded = boot.history.then((snapshot) => client.loadHistory(snapshot));
    const firstTick = new Promise<void>((resolve) => {
      const off = client.onTick(() => {
        off();
        resolve();
      });
    });
    await Promise.race([loaded, firstTick]);
    // Live data works without history, so a late failure costs the past, not the page.
    loaded.catch((error: Error) => client.historyError.set(error.message));
    return client;
  }

  private constructor(
    private readonly source: DataSource,
    machines: Machine[],
    buffer: TelemetryBuffer,
    openFaults: LogEvent[],
    lastEventId: number,
  ) {
    this.machines = machines;
    this.buffer = buffer;
    this.byId = new Map(machines.map((m, i) => [m.id, i]));
    this.openFaults = new Signal(openFaults);
    this.lastEventId = new Signal(lastEventId);
    this.readings = new Signal(this.read());
  }

  get kind(): DataSource['kind'] {
    return this.source.kind;
  }

  /** Right edge of the live charts. Holds still while paused; data keeps arriving underneath. */
  get now(): number {
    return this.paused.get() ? this.pausedAt : this.buffer.lastTime;
  }

  private start(): void {
    this.stop ??= this.source.subscribe({
      status: this.status.set,
      event: (event) => this.receive(event),
      openFaults: (faults) => this.openFaults.set(sortFaults(faults)),
      tick: (tick) => {
        this.buffer.push(tick);
        this.early?.push(tick);
        const now = performance.now();
        if (now - this.lastPublish >= 1000) {
          this.lastPublish = now;
          this.readings.set(this.read());
        }
        for (const listener of this.tickListeners) listener();
      },
    });
  }

  close(): void {
    this.stop?.();
    this.stop = null;
    this.source.close();
  }

  onTick(listener: () => void): () => void {
    this.tickListeners.add(listener);
    return () => this.tickListeners.delete(listener);
  }

  setPaused(paused: boolean): void {
    this.pausedAt = this.buffer.lastTime;
    this.paused.set(paused);
    for (const listener of this.tickListeners) listener();
  }

  indexOf(machineId: string): number {
    return this.byId.get(machineId) ?? -1;
  }

  machineName(machineId: string): string {
    return this.machines[this.indexOf(machineId)]?.name ?? machineId;
  }

  events(query: EventQuery, offset: number, limit: number, signal?: AbortSignal): Promise<EventPage> {
    return this.source.events(query, offset, limit, signal);
  }

  /** Shows the acknowledgement at once and puts the fault back if the server refuses it. */
  async acknowledge(event: LogEvent, input: AckInput): Promise<void> {
    const before = this.openFaults.get();
    this.openFaults.set(before.filter((e) => e.id !== event.id));
    try {
      this.receive(await this.source.acknowledge(event.id, input));
    } catch (error) {
      const current = this.openFaults.get();
      if (!current.some((e) => e.id === event.id)) this.openFaults.set(sortFaults([...current, event]));
      throw error;
    }
  }

  private loadHistory(snapshot: Snapshot): void {
    this.buffer.load(snapshot);
    for (const tick of this.early ?? []) this.buffer.push(tick);
    this.early = null;
    this.readings.set(this.read());
    for (const listener of this.tickListeners) listener();
  }

  private receive(event: LogEvent): void {
    if (event.id > this.lastEventId.get()) this.lastEventId.set(event.id);
    else this.lastUpdate.set(event);
    if (event.severity !== 'fault') return;
    const others = this.openFaults.get().filter((e) => e.id !== event.id);
    this.openFaults.set(event.ack ? others : sortFaults([...others, event]));
  }

  private read(): Reading[] {
    const { buffer } = this;
    const last = buffer.end - 1;
    return this.machines.map((_, m) => ({
      state: STATES[last < 0 ? 2 : buffer.states[buffer.stateOffset(m) + last]!] ?? 'stopped',
      values: Object.fromEntries(
        METRICS.map((metric, k) => [metric, last < 0 ? 0 : buffer.values[buffer.seriesOffset(m, k) + last]!]),
      ) as Record<Metric, number>,
    }));
  }
}

const sortFaults = (faults: LogEvent[]) => faults.sort((a, b) => b.t - a.t);

