import { describe, expect, it } from 'vitest';
import { TelemetryBuffer } from '../data/telemetryBuffer';
import { stateRuns, timeTicks, valueTicks } from './draw';
import { lttb } from './lttb';

describe('lttb', () => {
  const x = Float64Array.from({ length: 1000 }, (_, i) => i);
  const flat = new Float32Array(1000);
  const out = new Int32Array(1000);

  it('returns exactly the threshold, in order, with both ends kept', () => {
    const y = flat.map((_, i) => Math.sin(i / 20));
    expect(lttb(x, y, 0, 0, 1000, 50, out)).toBe(50);
    const picked = Array.from(out.subarray(0, 50));
    expect(picked).toEqual([...new Set(picked)].sort((a, b) => a - b));
    expect([picked[0], picked[49]]).toEqual([0, 999]);
  });

  it('keeps a one-sample spike that every-nth sampling would lose', () => {
    const y = flat.slice();
    y[503] = 100;
    const count = lttb(x, y, 0, 0, 1000, 20, out);
    expect(Array.from(out.subarray(0, count))).toContain(503);
  });

  it('passes short ranges through and handles empty ones', () => {
    expect(lttb(x, flat, 0, 10, 14, 50, out)).toBe(4);
    expect(Array.from(out.subarray(0, 4))).toEqual([10, 11, 12, 13]);
    expect(lttb(x, flat, 0, 5, 5, 50, out)).toBe(0);
  });
});

describe('stateRuns', () => {
  it('merges equal neighbours and splits where the stream dropped out', () => {
    const buffer = new TelemetryBuffer(1, 16);
    const samples: [number, number][] = [[0, 0], [1000, 0], [2000, 3], [3000, 3], [60_000, 3], [61_000, 0]];
    for (const [t, state] of samples) buffer.push({ t, values: [0, 0, 0], states: [state] });
    expect(stateRuns(buffer, 0, buffer.start, buffer.end)).toEqual([
      { state: 'running', from: 0, to: 2000 },
      { state: 'fault', from: 2000, to: 3000 },
      { state: 'fault', from: 60_000, to: 61_000 },
      { state: 'running', from: 61_000, to: 61_000 },
    ]);
  });
});

describe('ticks', () => {
  it('puts time ticks on round boundaries inside the domain', () => {
    expect(timeTicks({ from: 61_000, to: 301_000 }, 400)).toEqual([120_000, 180_000, 240_000, 300_000]);
  });
  it('uses round value steps', () => {
    expect(valueTicks(11_550, 4)).toEqual([0, 5000, 10_000]);
  });
});
