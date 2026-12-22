import { SEVERITIES, type Severity, type SortKey } from '../data/types';
import { Signal } from './emitter';

/** View state that belongs in the link, so any screen can be shared or reloaded as is. */
export type Route =
  | { page: 'floor'; range: Range }
  | { page: 'machine'; id: string; range: Range; from?: number; to?: number }
  | ({ page: 'events' } & EventFilters);

export interface EventFilters {
  machines: string[];
  severities: Severity[];
  text: string;
  sort: SortKey;
  dir: 'asc' | 'desc';
}

export const RANGES = [5, 15, 30] as const;
export type Range = (typeof RANGES)[number];

export const DEFAULT_FILTERS: EventFilters = { machines: [], severities: [], text: '', sort: 'time', dir: 'desc' };

const list = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

function parseRange(value: string | null): Range {
  const n = Number(value);
  return RANGES.find((r) => r === n) ?? 15;
}

export function parseRoute(hash: string): Route {
  const [path = '', search = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(search);
  const [, page, id] = path.split('/');

  if (page === 'machines' && id) {
    const from = Number(params.get('from'));
    const to = Number(params.get('to'));
    const zoom = from > 0 && to > from ? { from, to } : {};
    return { page: 'machine', id: decodeURIComponent(id), range: parseRange(params.get('range')), ...zoom };
  }
  if (page === 'events') {
    const sort = params.get('sort');
    return {
      page: 'events',
      machines: list(params.get('machine')),
      severities: list(params.get('severity')).filter((s): s is Severity => SEVERITIES.includes(s as Severity)),
      text: params.get('q') ?? '',
      sort: sort === 'machine' || sort === 'severity' ? sort : 'time',
      dir: params.get('dir') === 'asc' ? 'asc' : 'desc',
    };
  }
  return { page: 'floor', range: parseRange(params.get('range')) };
}

export function formatRoute(route: Route): string {
  const params = new URLSearchParams();
  if (route.page === 'events') {
    if (route.machines.length) params.set('machine', route.machines.join(','));
    if (route.severities.length) params.set('severity', route.severities.join(','));
    if (route.text) params.set('q', route.text);
    if (route.sort !== 'time') params.set('sort', route.sort);
    if (route.dir !== 'desc') params.set('dir', route.dir);
  } else {
    if (route.range !== 15) params.set('range', String(route.range));
    if (route.page === 'machine' && route.from && route.to) {
      params.set('from', String(Math.round(route.from)));
      params.set('to', String(Math.round(route.to)));
    }
  }
  const path =
    route.page === 'machine' ? `/machines/${encodeURIComponent(route.id)}` : route.page === 'events' ? '/events' : '/';
  const search = params.toString();
  return `#${path}${search ? `?${search}` : ''}`;
}

export const route = new Signal<Route>(parseRoute(typeof location === 'undefined' ? '' : location.hash));

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => route.set(parseRoute(location.hash)));
}

/** `replace` is for refinements (typing, zooming) that shouldn't each add a Back step. */
export function navigate(next: Route, options: { replace?: boolean } = {}): void {
  const hash = formatRoute(next);
  if (hash === location.hash) return;
  if (options.replace) {
    history.replaceState(null, '', hash);
    route.set(parseRoute(hash));
  } else {
    location.hash = hash;
  }
}
