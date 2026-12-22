import { useCallback, type PointerEvent } from 'react';
import type { PlantClient } from '../data/plantClient';
import { drawRun, GAP_MS, stateRuns } from './draw';
import { lttb } from './lttb';
import { useCanvas, type Surface } from './useCanvas';

const scratch = new Int32Array(4096);

interface Props {
  client: PlantClient;
  machine: number;
  rangeMs: number;
}

/** One machine's recent history: speed as a filled trace, everything but running as a marked block. */
export function LaneStrip({ client, machine, rangeMs }: Props) {
  const { buffer } = client;
  const rated = client.machines[machine]!.ratedSpeed;

  const draw = ({ ctx, width, height, colors }: Surface) => {
    const to = client.now;
    const from = to - rangeMs;
    const x = (t: number) => ((t - from) / rangeMs) * width;
    const y = (v: number) => height - (v / (rated * 1.05)) * (height - 3);
    const start = Math.max(buffer.start, buffer.lowerBound(from) - 1);
    const end = buffer.lowerBound(to + 1);

    for (const run of stateRuns(buffer, machine, start, end)) {
      if (run.state !== 'running') drawRun(ctx, colors, run.state, x(run.from), 0, x(run.to) - x(run.from), height);
    }

    const offset = buffer.seriesOffset(machine, 0);
    const count = lttb(buffer.t, buffer.values, offset, start, end, Math.min(Math.ceil(width), 2000), scratch);
    const segment = (first: number, last: number) => {
      ctx.beginPath();
      for (let i = first; i <= last; i++) {
        const s = scratch[i]!;
        ctx.lineTo(x(buffer.t[s]!), y(buffer.values[offset + s]!));
      }
      ctx.strokeStyle = colors.state.running;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineTo(x(buffer.t[scratch[last]!]!), height);
      ctx.lineTo(x(buffer.t[scratch[first]!]!), height);
      ctx.fillStyle = colors.state.running;
      ctx.globalAlpha = 0.28;
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    let first = 0;
    for (let i = 1; i <= count; i++) {
      if (i < count && buffer.t[scratch[i]!]! - buffer.t[scratch[i - 1]!]! <= Math.max(GAP_MS, (rangeMs / width) * 4)) continue;
      segment(first, i - 1);
      first = i;
    }

    const cursor = client.cursor.get();
    if (cursor !== null && cursor >= from && cursor <= to) {
      ctx.fillStyle = colors.ink;
      ctx.fillRect(Math.round(x(cursor)), 0, 1, height);
    }
  };

  const subscribe = useCallback(
    (redraw: () => void) => {
      const offTick = client.onTick(redraw);
      const offCursor = client.cursor.subscribe(redraw);
      return () => {
        offTick();
        offCursor();
      };
    },
    [client],
  );
  const ref = useCanvas(draw, subscribe);

  const track = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    client.cursor.set(client.now - rangeMs * (1 - (e.clientX - box.left) / box.width));
  };

  return (
    <canvas ref={ref} className="lane-strip" aria-hidden="true" onPointerMove={track} onPointerLeave={() => client.cursor.set(null)} />
  );
}
