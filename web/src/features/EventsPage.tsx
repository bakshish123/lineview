import { useEffect, useMemo, useState } from 'react';
import type { PlantClient } from '../data/plantClient';
import { SEVERITIES, type SortKey } from '../data/types';
import { SEVERITY_LABEL } from '../lib/format';
import { DEFAULT_FILTERS, navigate, type EventFilters, type Route } from '../lib/route';
import { Combobox } from '../ui/Combobox';
import { EventGrid } from './EventGrid';

export function EventsPage({ client, route }: { client: PlantClient; route: Extract<Route, { page: 'events' }> }) {
  const { machines, severities, text, sort, dir } = route;
  const filters: EventFilters = { machines, severities, text, sort, dir };
  const options = useMemo(
    () => client.machines.map((m) => ({ value: m.id, label: m.name, hint: `${m.kind}, ${m.line}` })),
    [client],
  );
  const update = (change: Partial<EventFilters>) => navigate({ page: 'events', ...filters, ...change }, { replace: true });

  // The field updates on every keystroke; the query (and the link) waits for a pause.
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  useEffect(() => {
    if (draft === text) return;
    const timer = setTimeout(() => update({ text: draft }), 200);
    return () => clearTimeout(timer);
  });

  const onSort = (key: SortKey) =>
    update(key === sort ? { dir: dir === 'asc' ? 'desc' : 'asc' } : { sort: key, dir: key === 'machine' ? 'asc' : 'desc' });

  return (
    <div className="events-page">
      <div className="page-head">
        <h1>Event log</h1>
      </div>
      <div className="filters">
        <Combobox label="Machines" placeholder="All machines" options={options} selected={machines} onChange={(next) => update({ machines: next })} />
        <label className="search">
          Search
          <input type="search" value={draft} placeholder="Message or code" onChange={(e) => setDraft(e.target.value)} />
        </label>
        <fieldset className="checks">
          <legend>Severity</legend>
          {SEVERITIES.map((s) => (
            <label key={s}>
              <input
                type="checkbox"
                checked={severities.includes(s)}
                onChange={(e) => update({ severities: e.target.checked ? [...severities, s] : severities.filter((x) => x !== s) })}
              />
              {SEVERITY_LABEL[s]}
            </label>
          ))}
        </fieldset>
      </div>
      <EventGrid client={client} filters={filters} onSort={onSort} onClear={() => update(DEFAULT_FILTERS)} />
    </div>
  );
}
