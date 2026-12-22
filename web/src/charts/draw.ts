import type { TelemetryBuffer } from '../data/telemetryBuffer';
import { STATES, type MachineState } from '../data/types';
import type { Palette } from '../lib/theme';

export interface Domain {
  from: number;
  to: number;
}

/** A hole longer than this breaks the line: it means the stream was down, not that nothing changed. */
export const GAP_MS = 5000;

export interface StateRun {
  state: MachineState;
  from: number;
  to: number;
}

/** Collapses consecutive samples in the same state into runs. */
export function stateRuns(buffer: TelemetryBuffer, machine: number, from: number, to: number): StateRun[] {
  const runs: StateRun[] = [];
  const base = buffer.stateOffset(machine);
  let begin = from;
  for (let i = from + 1; i <= to; i++) {
    const ends = i === to || buffer.states[base + i] !== buffer.states[base + begin];
    const gap = i < to && buffer.t[i]! - buffer.t[i - 1]! > GAP_MS;
    if (!ends && !gap) continue;
    runs.push({
      state: STATES[buffer.states[base + begin]!]!,
      from: buffer.t[begin]!,
      to: i === to || gap ? buffer.t[i - 1]! : buffer.t[i]!,
    });
    begin = i;
  }
  return runs;
}

/** Fills a run at full height. Faults also get a hatch so they don't rely on color alone. */
export function drawRun(
  ctx: CanvasRenderingContext2D,
  colors: Palette,
  state: MachineState,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const w = Math.max(width, 1);
  ctx.fillStyle = colors.state[state];
  ctx.globalAlpha = state === 'fault' ? 0.24 : state === 'setup' ? 0.2 : 0.16;
  ctx.fillRect(x, y, w, height);
  if (state === 'fault') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, height);
    ctx.clip();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = colors.state.fault;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    // Anchored to the run's start so the pattern scrolls with the data.
    for (let d = -height; d < w; d += 6) {
      ctx.moveTo(x + d, y + height);
      ctx.lineTo(x + d + height, y);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

const STEPS = [5e3, 10e3, 15e3, 30e3, 60e3, 120e3, 300e3, 600e3, 900e3];

export function timeTicks({ from, to }: Domain, width: number, minGap = 90): number[] {
  const target = ((to - from) * minGap) / Math.max(width, 1);
  const step = STEPS.find((s) => s >= target) ?? STEPS.at(-1)!;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) ticks.push(t);
  return ticks;
}

export function valueTicks(max: number, count: number): number[] {
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 1e-6; v += step) ticks.push(v);
  return ticks;
}
