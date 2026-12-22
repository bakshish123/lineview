import { describe, expect, it } from 'vitest';
import { decodeSnapshot } from './snapshot';
import { TelemetryBuffer } from './telemetryBuffer';

const tick = (t: number) => ({ t, values: [t, t * 2, t * 3], states: [t % 4] });

function filled(count: number, capacity = 8): TelemetryBuffer {
  const buffer = new TelemetryBuffer(1, capacity);
  for (let i = 1; i <= count; i++) buffer.push(tick(i * 10));
  return buffer;
}

const window = (b: TelemetryBuffer) => Array.from(b.t.subarray(b.start, b.end));

describe('TelemetryBuffer', () => {
  it.each([0, 1, 7, 8, 9, 15, 16, 17, 100])('keeps the newest samples contiguous and in order after %i pushes', (count) => {
    const buffer = filled(count);
    const size = Math.min(count, 8);
    expect(window(buffer)).toEqual(Array.from({ length: size }, (_, i) => (count - size + i + 1) * 10));
    const speed = buffer.seriesOffset(0, 0);
    expect(Array.from(buffer.values.subarray(speed + buffer.start, speed + buffer.end))).toEqual(window(buffer));
  });

  it('ignores duplicate and late ticks, which a reconnect can produce', () => {
    const buffer = filled(3);
    buffer.push(tick(30));
    buffer.push(tick(5));
    expect(window(buffer)).toEqual([10, 20, 30]);
  });

  it('finds samples by time after wrapping', () => {
    const buffer = filled(12); // holds 50..120
    const at = (i: number) => buffer.t[i];
    expect(at(buffer.lowerBound(75))).toBe(80);
    expect(buffer.lowerBound(0)).toBe(buffer.start);
    expect(buffer.lowerBound(999)).toBe(buffer.end);
    expect(at(buffer.nearest(74))).toBe(70);
    expect(at(buffer.nearest(76))).toBe(80);
    expect(at(buffer.nearest(-1))).toBe(50);
    expect(at(buffer.nearest(999))).toBe(120);
    expect(new TelemetryBuffer(1, 4).nearest(5)).toBe(-1);
  });
});

describe('decodeSnapshot', () => {
  const encode = (machines: number, samples: number) => {
    const buffer = new ArrayBuffer(16 + samples * 8 + machines * 3 * samples * 4 + machines * samples);
    new Uint32Array(buffer, 0, 4).set([0x3154564c, machines, samples, 0]);
    new Float64Array(buffer, 16, samples).set(Array.from({ length: samples }, (_, i) => i + 1));
    return buffer;
  };

  it('views the parts in place and loads into a buffer', () => {
    const snapshot = decodeSnapshot(encode(2, 3));
    expect([snapshot.t.length, snapshot.values.length, snapshot.states.length]).toEqual([3, 18, 6]);
    const buffer = new TelemetryBuffer(2, 8);
    buffer.load(snapshot);
    expect(window(buffer)).toEqual([1, 2, 3]);
  });

  it('rejects truncated and unknown data', () => {
    expect(() => decodeSnapshot(encode(2, 3).slice(0, -1))).toThrow('truncated');
    expect(() => decodeSnapshot(new ArrayBuffer(4))).toThrow('truncated');
    expect(() => decodeSnapshot(new ArrayBuffer(16))).toThrow('unknown format');
  });
});
