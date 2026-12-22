import { METRIC_COUNT, type Snapshot, type Tick } from './types';

/**
 * Fixed-size history for every machine, stored as typed arrays.
 *
 * Each sample is written twice, at `i` and `i + capacity`. That costs 2x memory but
 * means the live window is always one contiguous range, so charts can scan it directly
 * with no wrap-around branch, no copying and no per-frame garbage.
 */
export class TelemetryBuffer {
  readonly t: Float64Array;
  readonly values: Float32Array;
  readonly states: Uint8Array;
  private next = 0;
  private count = 0;

  constructor(
    readonly machines: number,
    readonly capacity: number,
  ) {
    const span = capacity * 2;
    this.t = new Float64Array(span);
    this.values = new Float32Array(span * machines * METRIC_COUNT);
    this.states = new Uint8Array(span * machines);
  }

  get size(): number {
    return this.count;
  }

  /** Index of the oldest sample. Valid samples are [start, end). */
  get start(): number {
    return this.count < this.capacity ? 0 : this.next;
  }

  get end(): number {
    return this.start + this.count;
  }

  get lastTime(): number {
    return this.count ? this.t[this.end - 1]! : 0;
  }

  /** Offset to add to a sample index to read one machine's metric from `values`. */
  seriesOffset(machine: number, metric: number): number {
    return (machine * METRIC_COUNT + metric) * this.capacity * 2;
  }

  stateOffset(machine: number): number {
    return machine * this.capacity * 2;
  }

  push(tick: Tick): void {
    // Out-of-order or duplicate ticks happen after a reconnect; time must stay sorted for lowerBound.
    if (this.count && tick.t <= this.lastTime) return;
    const a = this.next;
    const b = a + this.capacity;
    this.t[a] = this.t[b] = tick.t;
    for (let m = 0; m < this.machines; m++) {
      for (let k = 0; k < METRIC_COUNT; k++) {
        const base = this.seriesOffset(m, k);
        this.values[base + a] = this.values[base + b] = tick.values[m * METRIC_COUNT + k]!;
      }
      const base = this.stateOffset(m);
      this.states[base + a] = this.states[base + b] = tick.states[m]!;
    }
    this.next = (a + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  load(snapshot: Snapshot): void {
    this.next = 0;
    this.count = 0;
    const n = snapshot.t.length;
    const values = new Float32Array(this.machines * METRIC_COUNT);
    const states = new Uint8Array(this.machines);
    for (let i = Math.max(0, n - this.capacity); i < n; i++) {
      for (let c = 0; c < values.length; c++) values[c] = snapshot.values[c * n + i]!;
      for (let m = 0; m < this.machines; m++) states[m] = snapshot.states[m * n + i]!;
      this.push({ t: snapshot.t[i]!, values, states });
    }
  }

  /** First sample index in [start, end] whose time is >= `time`. */
  lowerBound(time: number): number {
    let lo = this.start;
    let hi = this.end;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.t[mid]! < time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Sample index closest to `time`, or -1 when empty. */
  nearest(time: number): number {
    if (!this.count) return -1;
    const i = this.lowerBound(time);
    if (i <= this.start) return this.start;
    if (i >= this.end) return this.end - 1;
    return time - this.t[i - 1]! <= this.t[i]! - time ? i - 1 : i;
  }
}
