import { useCallback, useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { PlantClient } from '../data/plantClient';
import { METRICS, type Metric } from '../data/types';
import { formatClock, formatClockShort, formatMetric, METRIC_LABEL, metricUnit } from '../lib/format';
import { useSignal } from '../lib/useSignal';
import { drawRun, GAP_MS, stateRuns, timeTicks, valueTicks, type Domain } from './draw';
import { lttb } from './lttb';
import { useCanvas, type Surface } from './useCanvas';

const scratch = new Int32Array(4096);
const LEFT = 56;
const BOTTOM = 22;
const TOP = 8;
const MIN_ZOOM_MS = 10_000;

interface Props {
  client: PlantClient;
  machine: number;
  metric: Metric;
  rangeMs: number;
  /** Fixed window. Leave out to follow live data. */
  zoom: Domain | null;
  onZoom(zoom: Domain | null): void;
}

/**
 * Canvas line chart. Drag to zoom, double-click to go back to live.
 *
 * To assistive technology it is a slider over time: arrow keys move the reading and each
 * step is announced as "14:03:10, 9,912 sheets/h", which a bitmap could never convey.
 */
export function TimeSeriesChart({ client, machine, metric, rangeMs, zoom, onZoom }: Props) {
  const { buffer } = client;
  const info = client.machines[machine]!;
  const k = METRICS.indexOf(metric);
  const offset = buffer.seriesOffset(machine, k);
  const unit = metricUnit(metric, info);
  const brush = useRef<{ start: number; end: number } | null>(null);
  const redraw = useRef<() => void>(() => {});
  const titleId = useId();

  const domain = (): Domain => zoom ?? { from: client.now - rangeMs, to: client.now };

  const draw = ({ ctx, width, height, colors }: Surface) => {
    const { from, to } = domain();
    const plotW = width - LEFT;
    const plotH = height - BOTTOM - TOP;
    const x = (t: number) => LEFT + ((t - from) / (to - from)) * plotW;
    const start = Math.max(buffer.start, buffer.lowerBound(from) - 1);
    const end = Math.min(buffer.end, buffer.lowerBound(to) + 1);

    let max = metric === 'speed' ? info.ratedSpeed : metric === 'temperature' ? 80 : 4;
    for (let i = start; i < end; i++) max = Math.max(max, buffer.values[offset + i]!);
    max *= 1.05;
    const y = (v: number) => TOP + plotH - (v / max) * plotH;

    ctx.font = '500 12px "Archivo Variable", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const v of valueTicks(max, 4)) {
      if (y(v) < TOP) continue;
      ctx.fillStyle = colors.rule;
      ctx.fillRect(LEFT, Math.round(y(v)), plotW, 1);
      ctx.fillStyle = colors.muted;
      ctx.fillText(v >= 1000 ? `${v / 1000}k` : String(+v.toFixed(1)), LEFT - 8, y(v));
    }
    ctx.textAlign = 'center';
    const label = to - from < 240_000 ? formatClock : formatClockShort;
    for (const t of timeTicks({ from, to }, plotW, 100)) {
      if (x(t) < LEFT + 24 || x(t) > width - 24) continue;
      ctx.fillStyle = colors.muted;
      ctx.fillText(label(t), x(t), height - BOTTOM / 2 + 2);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(LEFT, 0, plotW, height);
    ctx.clip();
    for (const run of stateRuns(buffer, machine, start, end)) {
      if (run.state !== 'running') drawRun(ctx, colors, run.state, x(run.from), TOP, x(run.to) - x(run.from), plotH);
    }

    const count = lttb(buffer.t, buffer.values, offset, start, end, Math.min(Math.ceil(plotW), 2000), scratch);
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const maxGap = Math.max(GAP_MS, ((to - from) / plotW) * 4);
    for (let i = 0; i < count; i++) {
      const s = scratch[i]!;
      const broken = i === 0 || buffer.t[s]! - buffer.t[scratch[i - 1]!]! > maxGap;
      ctx[broken ? 'moveTo' : 'lineTo'](x(buffer.t[s]!), y(buffer.values[offset + s]!));
    }
    ctx.stroke();

    if (brush.current) {
      const a = x(brush.current.start);
      const b = x(brush.current.end);
      ctx.fillStyle = colors.ink;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(Math.min(a, b), TOP, Math.abs(b - a), plotH);
      ctx.globalAlpha = 1;
    }

    const cursor = client.cursor.get();
    if (cursor !== null && cursor >= from && cursor <= to) {
      const s = buffer.nearest(cursor);
      const value = buffer.values[offset + s]!;
      const cx = x(buffer.t[s]!);
      ctx.fillStyle = colors.ink;
      ctx.fillRect(Math.round(cx), TOP, 1, plotH);
      ctx.beginPath();
      ctx.arc(cx, y(value), 4, 0, Math.PI * 2);
      ctx.fill();
      const text = `${formatMetric(metric, value)} ${unit}`;
      ctx.font = '600 13px "Archivo Variable", sans-serif';
      const w = ctx.measureText(text).width + 14;
      const left = cx + w + 10 > width ? cx - w - 8 : cx + 8;
      ctx.fillRect(left, TOP + 2, w, 22);
      ctx.fillStyle = colors.surface;
      ctx.textAlign = 'left';
      ctx.fillText(text, left + 7, TOP + 14);
    }
    ctx.restore();
  };

  const subscribe = useCallback(
    (request: () => void) => {
      redraw.current = request;
      const offs = [client.onTick(request), client.cursor.subscribe(request)];
      return () => offs.forEach((off) => off());
    },
    [client],
  );
  const canvas = useCanvas(draw, subscribe);

  const timeAt = (e: PointerEvent<HTMLElement>): number => {
    const box = e.currentTarget.getBoundingClientRect();
    const { from, to } = domain();
    const ratio = Math.min(1, Math.max(0, (e.clientX - box.left - LEFT) / (box.width - LEFT)));
    return from + ratio * (to - from);
  };

  const finishBrush = () => {
    const selection = brush.current;
    brush.current = null;
    redraw.current();
    if (!selection) return;
    const from = Math.min(selection.start, selection.end);
    const to = Math.max(selection.start, selection.end);
    if (to - from >= MIN_ZOOM_MS) onZoom({ from, to });
  };

  const zoomBy = (factor: number) => {
    const { from, to } = domain();
    const center = client.cursor.get() ?? (from + to) / 2;
    const span = (to - from) * factor;
    if (span < MIN_ZOOM_MS) return;
    if (span >= rangeMs) return onZoom(null);
    const left = Math.min(Math.max(center - span * ((center - from) / (to - from)), buffer.t[buffer.start]!), client.now - span);
    onZoom({ from: left, to: left + span });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const { from, to } = domain();
    const step = (to - from) / (e.shiftKey ? 10 : 60);
    const at = client.cursor.get() ?? to;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => client.cursor.set(Math.max(from, at - step)),
      ArrowRight: () => client.cursor.set(Math.min(to, at + step)),
      Home: () => client.cursor.set(from),
      End: () => client.cursor.set(to),
      '+': () => zoomBy(0.5),
      '=': () => zoomBy(0.5),
      '-': () => zoomBy(2),
      Escape: () => {
        client.cursor.set(null);
        onZoom(null);
      },
    };
    const action = keys[e.key];
    if (!action || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    action();
  };

  return (
    <section className="chart" aria-labelledby={titleId}>
      <h2 id={titleId}>
        {METRIC_LABEL[metric]} <span className="unit">{unit}</span>
      </h2>
      <div
        className="chart-plot"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const t = timeAt(e);
          brush.current = { start: t, end: t };
        }}
        onPointerMove={(e) => {
          const t = timeAt(e);
          if (brush.current) brush.current.end = t;
          client.cursor.set(t);
        }}
        onPointerUp={finishBrush}
        onPointerCancel={() => {
          brush.current = null;
          redraw.current();
        }}
        onPointerLeave={() => client.cursor.set(null)}
        onDoubleClick={() => onZoom(null)}
      >
        <ChartSlider client={client} label={`${METRIC_LABEL[metric]} over time`} offset={offset} metric={metric} unit={unit} onKeyDown={onKeyDown} />
        <canvas ref={canvas} aria-hidden="true" />
      </div>
    </section>
  );
}

/** Separate component so moving the pointer re-renders one element, not the chart. */
function ChartSlider(props: {
  client: PlantClient;
  label: string;
  offset: number;
  metric: Metric;
  unit: string;
  onKeyDown(e: KeyboardEvent): void;
}) {
  const { client, label, offset, metric, unit, onKeyDown } = props;
  const { buffer } = client;
  const cursor = useSignal(client.cursor);
  const s = buffer.nearest(cursor ?? client.now);
  const t = buffer.t[Math.max(s, 0)]!;
  return (
    <div
      className="chart-slider"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="horizontal"
      aria-valuemin={Math.round(buffer.t[buffer.start]! / 1000)}
      aria-valuemax={Math.round(buffer.lastTime / 1000)}
      aria-valuenow={Math.round(t / 1000)}
      aria-valuetext={`${formatClock(t)}, ${formatMetric(metric, buffer.values[offset + s]!)} ${unit}`}
      onKeyDown={onKeyDown}
      onBlur={() => client.cursor.set(null)}
    />
  );
}
