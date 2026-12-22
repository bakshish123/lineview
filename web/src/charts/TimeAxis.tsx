import { useCallback } from 'react';
import type { PlantClient } from '../data/plantClient';
import { formatClock, formatClockShort } from '../lib/format';
import { timeTicks } from './draw';
import { useCanvas, type Surface } from './useCanvas';

/** Clock times for the lanes below it. Shows the exact time under the pointer. */
export function TimeAxis({ client, rangeMs }: { client: PlantClient; rangeMs: number }) {
  const draw = ({ ctx, width, height, colors }: Surface) => {
    const to = client.now;
    const domain = { from: to - rangeMs, to };
    const x = (t: number) => ((t - domain.from) / rangeMs) * width;
    ctx.font = '500 12px "Archivo Variable", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.muted;
    const cursor = client.cursor.get();
    const cursorX = cursor !== null && cursor >= domain.from && cursor <= to ? x(cursor) : null;
    for (const t of timeTicks(domain, width)) {
      ctx.fillRect(Math.round(x(t)), height - 5, 1, 5);
      const label = formatClockShort(t);
      const half = ctx.measureText(label).width / 2;
      const covered = cursorX !== null && Math.abs(cursorX - x(t)) < half + 36;
      if (!covered && x(t) - half >= 0 && x(t) + half <= width) ctx.fillText(label, x(t) - half, height / 2 - 3);
    }
    if (cursor === null || cursorX === null) return;
    const label = formatClock(cursor);
    const w = ctx.measureText(label).width + 12;
    const left = Math.min(Math.max(cursorX - w / 2, 0), width - w);
    ctx.fillStyle = colors.ink;
    ctx.fillRect(left, 0, w, height - 6);
    ctx.fillRect(Math.round(cursorX), height - 6, 1, 6);
    ctx.fillStyle = colors.surface;
    ctx.fillText(label, left + 6, height / 2 - 3);
  };
  const subscribe = useCallback(
    (redraw: () => void) => {
      const offs = [client.onTick(redraw), client.cursor.subscribe(redraw)];
      return () => offs.forEach((off) => off());
    },
    [client],
  );
  return <canvas ref={useCanvas(draw, subscribe)} className="time-axis" aria-hidden="true" />;
}
