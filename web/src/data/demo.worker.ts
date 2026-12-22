import { DemoEngine } from './demoEngine';
import type { AckInput, EventQuery } from './types';

export type DemoRequest =
  | { id: number; method: 'bootstrap' }
  | { id: number; method: 'events'; query: EventQuery; offset: number; limit: number }
  | { id: number; method: 'acknowledge'; eventId: number; input: AckInput };

const TICK_MS = 250;
let engine: DemoEngine | null = null;

function emit(): void {
  for (const event of engine!.drain()) postMessage({ type: 'event', event });
}

function handle(request: DemoRequest): unknown {
  if (request.method === 'bootstrap') {
    engine = new DemoEngine();
    setInterval(() => {
      postMessage({ type: 'tick', tick: engine!.step(Date.now()) });
      emit();
    }, TICK_MS);
    return engine.bootstrap();
  }
  if (!engine) throw new Error('Demo data is not ready');
  if (request.method === 'events') return engine.query(request.query, request.offset, request.limit);
  return engine.acknowledge(request.eventId, request.input);
}

addEventListener('message', ({ data }: MessageEvent<DemoRequest>) => {
  try {
    postMessage({ type: 'reply', id: data.id, result: handle(data) });
    if (data.method === 'acknowledge') emit();
  } catch (error) {
    postMessage({ type: 'reply', id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
});
