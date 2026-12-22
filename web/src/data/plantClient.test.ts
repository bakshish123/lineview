import { describe, expect, it, vi } from 'vitest';
import { PlantClient } from './plantClient';
import type { DataSource, LogEvent, Snapshot, StreamHandlers, Tick } from './types';

const fault = (id: number, by?: string): LogEvent => ({
  id, t: id, machineId: 'm', severity: 'fault', code: 'JAM', message: 'Jam', ack: by ? { by, note: '', t: 9 } : null,
});

const PAST: Snapshot = { machines: 1, t: Float64Array.of(1), values: Float32Array.of(5, 6, 7), states: Uint8Array.of(3) };

async function setup(acknowledge: DataSource['acknowledge'], history = Promise.resolve(PAST), firstTick?: Tick) {
  let handlers!: StreamHandlers;
  const source: DataSource = {
    kind: 'server',
    bootstrap: async () => ({
      machines: [{ id: 'm', name: 'M', kind: '', line: '', ratedSpeed: 100, unit: '' }],
      history,
      openFaults: [fault(2), fault(1)],
      lastEventId: 2,
    }),
    events: async () => ({ total: 0, rows: [] }),
    acknowledge,
    subscribe: (h) => {
      handlers = h;
      if (firstTick) queueMicrotask(() => h.tick(firstTick));
      return () => {};
    },
    close: () => {},
  };
  const client = await PlantClient.open(source);
  return { client, handlers, open: () => client.openFaults.get().map((e) => e.id) };
}

describe('PlantClient', () => {
  it('hides an acknowledged fault at once, before the server answers', async () => {
    const { client, open } = await setup(() => new Promise(() => {}));
    void client.acknowledge(fault(2), { by: 'Ana', note: '' });
    expect(open()).toEqual([1]);
  });

  it('puts the fault back in order when the server refuses', async () => {
    const { client, open } = await setup(() => Promise.reject(new Error('offline')));
    await expect(client.acknowledge(fault(2), { by: 'Ana', note: '' })).rejects.toThrow('offline');
    expect(open()).toEqual([2, 1]);
  });

  it("applies other people's acknowledgements and new faults from the stream", async () => {
    const { client, handlers, open } = await setup(vi.fn());
    handlers.event(fault(1, 'Ben'));
    expect(open()).toEqual([2]);
    expect(client.lastEventId.get()).toBe(2);
    handlers.event(fault(3));
    expect(open()).toEqual([3, 2]);
    expect(client.lastEventId.get()).toBe(3);
  });

  it('opens on the first live tick and slots slower history in underneath', async () => {
    let arrive!: (s: Snapshot) => void;
    const history = new Promise<Snapshot>((resolve) => (arrive = resolve));
    const { client, handlers } = await setup(vi.fn(), history, { t: 10, values: [1, 1, 1], states: [0] });
    handlers.tick({ t: 20, values: [2, 2, 2], states: [0] });
    const times = () => Array.from(client.buffer.t.subarray(client.buffer.start, client.buffer.end));
    expect(times()).toEqual([10, 20]);
    arrive(PAST);
    await vi.waitFor(() => expect(times()).toEqual([1, 10, 20]));
  });

  it('keeps live data when history fails', async () => {
    const history = new Promise<Snapshot>((_, reject) => setTimeout(() => reject(new Error('offline')), 5));
    const { client } = await setup(vi.fn(), history, { t: 10, values: [1, 1, 1], states: [0] });
    await vi.waitFor(() => expect(client.historyError.get()).toBe('offline'));
    expect(client.now).toBe(10);
  });

  it('holds the time axis still while paused, without losing data', async () => {
    const { client, handlers } = await setup(vi.fn());
    client.setPaused(true);
    handlers.tick({ t: 50, values: [1, 1, 1], states: [0] });
    expect(client.now).toBe(1);
    client.setPaused(false);
    expect(client.now).toBe(50);
  });
});
