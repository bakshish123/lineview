import type { DemoRequest } from './demo.worker';
import type { DemoBootstrap } from './demoEngine';
import type {
  AckInput,
  Bootstrap,
  DataSource,
  EventPage,
  EventQuery,
  LogEvent,
  StreamHandlers,
  Tick,
} from './types';

type Message =
  | { type: 'tick'; tick: Tick }
  | { type: 'event'; event: LogEvent }
  | { type: 'reply'; id: number; result?: unknown; error?: string };

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

/** Runs the plant simulation in a worker, so filtering 100,000 events never blocks the UI thread. */
export class DemoSource implements DataSource {
  readonly kind = 'demo';
  private readonly worker = new Worker(new URL('./demo.worker.ts', import.meta.url), { type: 'module' });
  private readonly pending = new Map<number, { resolve(value: never): void; reject(error: Error): void }>();
  private handlers: StreamHandlers | null = null;
  private nextId = 1;

  constructor() {
    this.worker.addEventListener('message', ({ data }: MessageEvent<Message>) => {
      if (data.type === 'tick') this.handlers?.tick(data.tick);
      else if (data.type === 'event') this.handlers?.event(data.event);
      else {
        const call = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) call?.reject(new Error(data.error));
        else call?.resolve(data.result as never);
      }
    });
  }

  async bootstrap(): Promise<Bootstrap> {
    const { snapshot, ...meta } = await this.call<DemoBootstrap>({ method: 'bootstrap' });
    return { ...meta, history: Promise.resolve(snapshot) };
  }

  async events(query: EventQuery, offset: number, limit: number, signal?: AbortSignal): Promise<EventPage> {
    const page = await this.call<EventPage>({ method: 'events', query, offset, limit });
    signal?.throwIfAborted();
    return page;
  }

  acknowledge(eventId: number, input: AckInput): Promise<LogEvent> {
    return this.call({ method: 'acknowledge', eventId, input });
  }

  subscribe(handlers: StreamHandlers): () => void {
    this.handlers = handlers;
    handlers.status('live');
    return () => {
      this.handlers = null;
    };
  }

  close(): void {
    this.worker.terminate();
  }

  private call<T>(request: WithoutId<DemoRequest>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: never) => void, reject });
      this.worker.postMessage({ ...request, id });
    });
  }
}
