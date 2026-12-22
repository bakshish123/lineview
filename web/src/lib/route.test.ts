import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute, type Route } from './route';

describe('routes', () => {
  const routes: Route[] = [
    { page: 'floor', range: 5 },
    { page: 'machine', id: 'fp-1', range: 30, from: 1000, to: 2000 },
    { page: 'machine', id: 'a/b ?', range: 15 },
    { page: 'events', machines: ['fp-1', 'dc-2'], severities: ['fault'], text: 'jam & 15%', sort: 'machine', dir: 'asc' },
  ];
  it.each(routes)('survives a round trip through the URL: %j', (route) => {
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it('leaves defaults out, so plain links stay short', () => {
    expect(formatRoute(parseRoute(''))).toBe('#/');
    expect(formatRoute(parseRoute('#/events'))).toBe('#/events');
  });

  it('falls back to defaults for junk in a hand-edited link', () => {
    expect(parseRoute('#/events?severity=loud&sort=x&dir=y')).toEqual({
      page: 'events', machines: [], severities: [], text: '', sort: 'time', dir: 'desc',
    });
    expect(parseRoute('#/machines/fp-1?from=9&to=3&range=7')).toEqual({ page: 'machine', id: 'fp-1', range: 15 });
    expect(parseRoute('#/nowhere')).toEqual({ page: 'floor', range: 15 });
  });
});
