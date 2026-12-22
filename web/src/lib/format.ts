import type { Machine, MachineState, Metric, Severity } from '../data/types';

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const clockShort = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
const integer = new Intl.NumberFormat();

export const formatClock = (t: number) => clock.format(t);
export const formatClockShort = (t: number) => clockShort.format(t);
export const formatDateTime = (t: number) => dateTime.format(t);
export const formatInteger = (n: number) => integer.format(Math.round(n));

export const STATE_LABEL: Record<MachineState, string> = {
  running: 'Running',
  setup: 'Setup',
  stopped: 'Stopped',
  fault: 'Fault',
};

export const SEVERITY_LABEL: Record<Severity, string> = { info: 'Info', warning: 'Warning', fault: 'Fault' };

export const METRIC_LABEL: Record<Metric, string> = {
  speed: 'Speed',
  temperature: 'Drive temperature',
  vibration: 'Vibration',
};

export function metricUnit(metric: Metric, machine: Machine): string {
  return metric === 'speed' ? machine.unit : metric === 'temperature' ? '°C' : 'mm/s';
}

export function formatMetric(metric: Metric, value: number): string {
  return metric === 'speed' ? formatInteger(value) : value.toFixed(metric === 'temperature' ? 1 : 2);
}

export function formatAgo(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
