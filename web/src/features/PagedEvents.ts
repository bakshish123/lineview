import type { PlantClient } from '../data/plantClient';
import type { EventQuery, LogEvent } from '../data/types';
import { Signal } from '../lib/emitter';

const BLOCK = 100;

export interface PagedState {
  /** Null until the first block arrives. */
  total: number | null;
  error: string | null;
  /** Changes whenever loaded rows change. */
  version: number;
}

/** Loads one query's rows in blocks as they scroll into view, and drops requests that scrolled past. */
export class PagedEvents {
  readonly state = new Signal<PagedState>({ total: null, error: null, version: 0 });
  private readonly blocks = new Map<number, LogEvent[]>();
  private readonly loading = new Map<number, AbortController>();
  private closed = false;

  constructor(
    private readonly client: PlantClient,
    private readonly query: EventQuery,
  ) {
    void this.load(0);
  }

  row = (index: number): LogEvent | undefined => this.blocks.get(Math.floor(index / BLOCK))?.[index % BLOCK];

  ensure = (from: number, to: number): void => {
    const first = Math.floor(from / BLOCK);
    const last = Math.floor((to - 1) / BLOCK);
    for (const [block, controller] of this.loading) {
      if (block !== 0 && (block < first || block > last)) {
        controller.abort();
        this.loading.delete(block);
      }
    }
    for (let b = first; b <= last; b++) void this.load(b);
  };

  retry = (): void => {
    this.state.set({ ...this.state.get(), error: null });
    void this.load(0);
  };

  patch(event: LogEvent): void {
    for (const rows of this.blocks.values()) {
      const i = rows.findIndex((r) => r.id === event.id);
      if (i < 0) continue;
      rows[i] = event;
      this.bump({});
      return;
    }
  }

  close(): void {
    this.closed = true;
    for (const controller of this.loading.values()) controller.abort();
  }

  private async load(block: number): Promise<void> {
    if (this.blocks.has(block) || this.loading.has(block)) return;
    const controller = new AbortController();
    this.loading.set(block, controller);
    try {
      const page = await this.client.events(this.query, block * BLOCK, BLOCK, controller.signal);
      if (this.closed || controller.signal.aborted) return;
      this.blocks.set(block, page.rows);
      this.bump({ total: page.total, error: null });
    } catch (error) {
      if (this.closed || controller.signal.aborted) return;
      this.bump({ error: error instanceof Error ? error.message : 'Events could not be loaded' });
    } finally {
      if (this.loading.get(block) === controller) this.loading.delete(block);
    }
  }

  private bump(change: Partial<PagedState>): void {
    const current = this.state.get();
    this.state.set({ ...current, ...change, version: current.version + 1 });
  }
}
