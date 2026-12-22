export const METRICS = ['speed', 'temperature', 'vibration'] as const;
export type Metric = (typeof METRICS)[number];
export const METRIC_COUNT = METRICS.length;

/** Index in this array is the wire value used by the server and the ring buffer. */
export const STATES = ['running', 'setup', 'stopped', 'fault'] as const;
export type MachineState = (typeof STATES)[number];

export interface Machine {
  id: string;
  name: string;
  kind: string;
  line: string;
  ratedSpeed: number;
  unit: string;
}

export const SEVERITIES = ['info', 'warning', 'fault'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Ack {
  by: string;
  note: string;
  t: number;
}

export interface LogEvent {
  id: number;
  t: number;
  machineId: string;
  severity: Severity;
  code: string;
  message: string;
  ack: Ack | null;
}

export type SortKey = 'time' | 'machine' | 'severity';

export interface EventQuery {
  machines: string[];
  severities: Severity[];
  text: string;
  sort: SortKey;
  dir: 'asc' | 'desc';
  /** Pins the result set so rows don't shift under the reader while new events arrive. */
  maxId: number;
}

export interface EventPage {
  total: number;
  rows: LogEvent[];
}

export interface Tick {
  t: number;
  /** machine-major: [m0.speed, m0.temperature, m0.vibration, m1.speed, ...] */
  values: ArrayLike<number>;
  states: ArrayLike<number>;
}

export interface Snapshot {
  machines: number;
  t: Float64Array;
  /** [machine][metric][sample], flattened */
  values: Float32Array;
  /** [machine][sample], flattened */
  states: Uint8Array;
}

export interface Bootstrap {
  machines: Machine[];
  /** Arrives separately, so the page can show live readings before 30 minutes of history load. */
  history: Promise<Snapshot>;
  openFaults: LogEvent[];
  lastEventId: number;
}

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

export interface StreamHandlers {
  tick(tick: Tick): void;
  /** A new event, or an existing one whose acknowledgement changed. */
  event(event: LogEvent): void;
  /** The full list, sent after every (re)connect so nothing missed while offline stays on screen. */
  openFaults(faults: LogEvent[]): void;
  status(status: StreamStatus): void;
}

export interface AckInput {
  by: string;
  note: string;
}

/** Everything the UI needs from a backend. Implemented by the Go server and by the in-browser demo. */
export interface DataSource {
  readonly kind: 'server' | 'demo';
  bootstrap(): Promise<Bootstrap>;
  events(query: EventQuery, offset: number, limit: number, signal?: AbortSignal): Promise<EventPage>;
  acknowledge(id: number, input: AckInput): Promise<LogEvent>;
  subscribe(handlers: StreamHandlers): () => void;
  close(): void;
}
