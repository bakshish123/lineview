import { decodeSnapshot } from './snapshot';
import type {
  AckInput,
  Bootstrap,
  DataSource,
  EventPage,
  EventQuery,
  LogEvent,
  Machine,
  StreamHandlers,
} from './types';

interface WireTick {
  t: number;
  v: number[];
  /** One digit per machine. */
  s: string;
}

/** Talks to the Go server: JSON for queries, a binary blob for history, Server-Sent Events for live data. */
export class ServerSource implements DataSource {
  readonly kind = 'server';
  private lastEventId = 0;

  constructor(private readonly base: string) {}

  async bootstrap(): Promise<Bootstrap> {
    const history = this.request('/api/telemetry')
      .then((r) => r.arrayBuffer())
      .then(decodeSnapshot);
    const meta = await this.json<{ machines: Machine[]; openFaults: LogEvent[]; lastEventId: number }>('/api/bootstrap');
    this.lastEventId = meta.lastEventId;
    return { ...meta, history };
  }

  events(query: EventQuery, offset: number, limit: number, signal?: AbortSignal): Promise<EventPage> {
    const params = new URLSearchParams({
      sort: query.sort,
      dir: query.dir,
      maxId: String(query.maxId),
      offset: String(offset),
      limit: String(limit),
    });
    if (query.machines.length) params.set('machine', query.machines.join(','));
    if (query.severities.length) params.set('severity', query.severities.join(','));
    if (query.text.trim()) params.set('q', query.text.trim());
    return this.json(`/api/events?${params}`, { signal: signal ?? null });
  }

  acknowledge(id: number, input: AckInput): Promise<LogEvent> {
    return this.json(`/api/events/${id}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  }

  subscribe(handlers: StreamHandlers): () => void {
    handlers.status('connecting');
    // `since` covers the moment between bootstrap and here. On later reconnects the browser
    // sends Last-Event-ID, which the server prefers, so missed log events are replayed.
    const stream = new EventSource(`${this.base}/api/stream?since=${this.lastEventId}`);
    stream.addEventListener('open', () => handlers.status('live'));
    stream.addEventListener('error', () => handlers.status('reconnecting'));
    stream.addEventListener('tick', (e) => {
      const { t, v, s } = JSON.parse((e as MessageEvent<string>).data) as WireTick;
      handlers.tick({ t, values: v, states: Array.from(s, Number) });
    });
    stream.addEventListener('log', (e) => handlers.event(JSON.parse((e as MessageEvent<string>).data) as LogEvent));
    stream.addEventListener('faults', (e) => handlers.openFaults(JSON.parse((e as MessageEvent<string>).data) as LogEvent[]));
    return () => stream.close();
  }

  close(): void {}

  private async request(path: string, init?: RequestInit): Promise<Response> {
    const response = await fetch(this.base + path, init);
    if (response.ok) return response;
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `The server answered ${response.status}`);
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await this.request(path, init)).json() as Promise<T>;
  }
}

export async function isServerUp(base: string, timeoutMs: number): Promise<boolean> {
  try {
    return (await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(timeoutMs) })).ok;
  } catch {
    return false;
  }
}
