import { beforeEach, describe, expect, it } from 'vitest';
import { DemoEngine } from './demoEngine';
import type { EventQuery } from './types';

const NOW = 1_800_000_000_000;
const ALL: EventQuery = { machines: [], severities: [], text: '', sort: 'time', dir: 'desc', maxId: Infinity };

describe('DemoEngine', () => {
  let engine: DemoEngine;
  beforeEach(() => {
    engine = new DemoEngine({ now: NOW, pastEvents: 2000 });
  });

  it('is reproducible for a seed', () => {
    const again = new DemoEngine({ now: NOW, pastEvents: 2000 });
    expect(again.bootstrap().snapshot.values).toEqual(engine.bootstrap().snapshot.values);
    expect(again.query(ALL, 0, 50)).toEqual(engine.query(ALL, 0, 50));
  });

  it('pages without gaps or repeats', () => {
    const first = engine.query(ALL, 0, 100);
    const ids = [...first.rows, ...engine.query(ALL, 100, 100).rows].map((e) => e.id);
    expect(ids).toEqual(Array.from({ length: 200 }, (_, i) => first.total - i));
  });

  it('combines filters', () => {
    const { rows, total } = engine.query({ ...ALL, machines: ['fp-1'], severities: ['warning'], text: 'VIB' }, 0, 1000);
    expect(total).toBeGreaterThan(0);
    expect(rows.every((e) => e.machineId === 'fp-1' && e.severity === 'warning' && e.code === 'VIB-HIGH')).toBe(true);
  });

  it('keeps a pinned query stable while new events arrive', () => {
    const maxId = engine.bootstrap().lastEventId;
    const before = engine.query({ ...ALL, maxId }, 0, 50);
    for (let s = 1; s <= 600; s++) engine.step(NOW + s * 1000);
    expect(engine.drain().length).toBeGreaterThan(0);
    expect(engine.query({ ...ALL, maxId }, 0, 50).rows.map((e) => e.id)).toEqual(before.rows.map((e) => e.id));
  });

  it('acknowledges a fault once', () => {
    let fault = engine.bootstrap().openFaults[0];
    for (let s = 1; !fault; s++) {
      engine.step(NOW + s * 1000);
      fault = engine.bootstrap().openFaults[0];
    }
    engine.acknowledge(fault.id, { by: 'Ana', note: '' });
    expect(engine.bootstrap().openFaults.some((e) => e.id === fault.id)).toBe(false);
    expect(() => engine.acknowledge(fault.id, { by: 'Ben', note: '' })).toThrow('Already acknowledged by Ana');
  });
});
