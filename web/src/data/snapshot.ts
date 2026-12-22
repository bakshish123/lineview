import { METRIC_COUNT, type Snapshot } from './types';

const MAGIC = 0x3154564c; // "LVT1", little-endian

/**
 * Binary history format shared with the server (see server/telemetry.go):
 *   u32 magic, u32 machines, u32 samples, u32 reserved,
 *   f64 time[samples], f32 values[machines][metrics][samples], u8 states[machines][samples]
 * The typed arrays are views over the response, so nothing is parsed or copied.
 */
export function decodeSnapshot(buffer: ArrayBuffer): Snapshot {
  if (buffer.byteLength < 16) throw new Error('Telemetry history is truncated');
  const [magic, machines, samples] = new Uint32Array(buffer, 0, 4) as unknown as [number, number, number];
  if (magic !== MAGIC) throw new Error('Telemetry history has an unknown format');
  const valuesAt = 16 + samples * 8;
  const statesAt = valuesAt + machines * METRIC_COUNT * samples * 4;
  if (buffer.byteLength !== statesAt + machines * samples) throw new Error('Telemetry history is truncated');
  return {
    machines,
    t: new Float64Array(buffer, 16, samples),
    values: new Float32Array(buffer, valuesAt, machines * METRIC_COUNT * samples),
    states: new Uint8Array(buffer, statesAt, machines * samples),
  };
}
