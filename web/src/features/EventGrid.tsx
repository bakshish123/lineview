import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PlantClient } from '../data/plantClient';
import type { EventQuery, LogEvent, SortKey } from '../data/types';
import { formatDateTime, formatInteger } from '../lib/format';
import type { EventFilters } from '../lib/route';
import { useSignal } from '../lib/useSignal';
import { DataGrid, type Column } from '../ui/DataGrid';
import { SeverityTag } from '../ui/StateTag';
import { EventDialog } from './EventDialog';
import { PagedEvents } from './PagedEvents';

interface Props {
  client: PlantClient;
  filters: EventFilters;
  onSort(key: SortKey): void;
  onClear?(): void;
}

export function EventGrid({ client, filters, onSort, onClear }: Props) {
  const lastId = useSignal(client.lastEventId);
  const [maxId, setMaxId] = useState(lastId);
  const [selected, setSelected] = useState<LogEvent | null>(null);

  const queryKey = JSON.stringify({ ...filters, maxId } satisfies EventQuery);
  const pages = useMemo(() => new PagedEvents(client, JSON.parse(queryKey) as EventQuery), [client, queryKey]);
  useEffect(() => () => pages.close(), [pages]);
  useEffect(
    () =>
      client.lastUpdate.subscribe(() => {
        const event = client.lastUpdate.get();
        if (event) pages.patch(event);
      }),
    [client, pages],
  );

  const { total, error, version } = useSignal(pages.state);
  // A new identity per version, so the grid re-reads rows after a block loads.
  const getRow = useCallback((i: number) => (version >= 0 ? pages.row(i) : undefined), [pages, version]);

  const columns = useMemo<Column<LogEvent>[]>(
    () => [
      { key: 'time', header: 'Time', width: '150px', sortable: true, render: (e) => formatDateTime(e.t) },
      { key: 'machine', header: 'Machine', width: '96px', sortable: true, render: (e) => client.machineName(e.machineId) },
      { key: 'severity', header: 'Severity', width: '112px', sortable: true, render: (e) => <SeverityTag severity={e.severity} /> },
      { key: 'message', header: 'Event', width: 'minmax(240px, 1fr)', render: (e) => e.message },
      { key: 'code', header: 'Code', width: '112px', render: (e) => e.code },
      {
        key: 'ack',
        header: 'Acknowledged by',
        width: '150px',
        render: (e) => (e.severity !== 'fault' ? '' : e.ack ? e.ack.by : <strong>Not yet</strong>),
      },
    ],
    [client],
  );

  const fresh = lastId - maxId;

  return (
    <div className="event-grid">
      <div className="grid-summary">
        <p role="status">{total === null ? 'Loading events' : `${formatInteger(total)} ${total === 1 ? 'event' : 'events'}`}</p>
        {fresh > 0 && (
          <button type="button" className="button" onClick={() => setMaxId(lastId)}>
            Load {fresh} newer
          </button>
        )}
      </div>
      {error ? (
        <div className="problem" role="alert">
          <p>Events didn't load. {error}.</p>
          <button type="button" className="button" onClick={pages.retry}>
            Try again
          </button>
        </div>
      ) : (
        <DataGrid
          key={queryKey}
          label="Event log"
          columns={columns}
          rowCount={total ?? 0}
          getRow={getRow}
          sort={{ key: filters.sort, dir: filters.dir }}
          onSort={(key) => onSort(key as SortKey)}
          onRange={pages.ensure}
          onActivate={setSelected}
          empty={
            total === 0 && (
              <>
                <p>No events match these filters.</p>
                {onClear && (
                  <button type="button" className="button" onClick={onClear}>
                    Clear filters
                  </button>
                )}
              </>
            )
          }
        />
      )}
      {selected && <EventDialog client={client} event={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
