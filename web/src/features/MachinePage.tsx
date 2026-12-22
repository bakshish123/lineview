import { useMemo } from 'react';
import type { Domain } from '../charts/draw';
import { TimeSeriesChart } from '../charts/TimeSeriesChart';
import type { PlantClient } from '../data/plantClient';
import { METRICS } from '../data/types';
import { formatClock, formatMetric, METRIC_LABEL, metricUnit } from '../lib/format';
import { DEFAULT_FILTERS, formatRoute, navigate, type Route } from '../lib/route';
import { useSignal } from '../lib/useSignal';
import { StateTag } from '../ui/StateTag';
import { EventGrid } from './EventGrid';
import { LiveControls } from './LiveControls';

type Props = { client: PlantClient; route: Extract<Route, { page: 'machine' }> };

export function MachinePage({ client, route }: Props) {
  const index = client.indexOf(route.id);
  if (index < 0) {
    return (
      <div className="problem">
        <h1>No machine called “{route.id}”</h1>
        <p>It may have been renamed or removed from the plant.</p>
        <a className="button" href={formatRoute({ page: 'floor', range: 15 })}>
          Back to the floor
        </a>
      </div>
    );
  }
  return <Machine client={client} route={route} index={index} />;
}

function Machine({ client, route, index }: Props & { index: number }) {
  const machine = client.machines[index]!;
  const reading = useSignal(client.readings)[index]!;
  const zoom = useMemo<Domain | null>(
    () => (route.from && route.to ? { from: route.from, to: route.to } : null),
    [route.from, route.to],
  );
  const setZoom = (next: Domain | null) =>
    navigate({ page: 'machine', id: route.id, range: route.range, ...next }, { replace: true });
  const filters = useMemo(() => ({ ...DEFAULT_FILTERS, machines: [machine.id] }), [machine.id]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {machine.name} <span className="kind">{machine.kind}</span>
          </h1>
          <p className="machine-now">
            <StateTag state={reading.state} />
            {METRICS.map((metric) => (
              <span key={metric}>
                <span className="unit">{METRIC_LABEL[metric]}</span> {formatMetric(metric, reading.values[metric])}{' '}
                {metricUnit(metric, machine)}
              </span>
            ))}
          </p>
        </div>
        <LiveControls client={client} range={route.range} onRange={(range) => navigate({ page: 'machine', id: route.id, range }, { replace: true })} />
      </div>

      <div className="zoom-bar">
        {zoom ? (
          <>
            <p>
              Showing {formatClock(zoom.from)} to {formatClock(zoom.to)}
            </p>
            <button type="button" className="button" onClick={() => setZoom(null)}>
              Back to live
            </button>
          </>
        ) : (
          <p>Drag across a chart to zoom in. With the keyboard, focus a chart and use the arrow keys, + and −.</p>
        )}
      </div>

      <div className="charts">
        {METRICS.map((metric) => (
          <TimeSeriesChart key={metric} client={client} machine={index} metric={metric} rangeMs={route.range * 60_000} zoom={zoom} onZoom={setZoom} />
        ))}
      </div>

      <section className="machine-events" aria-labelledby="machine-events-title">
        <h2 id="machine-events-title">Event log for {machine.name}</h2>
        <EventGrid client={client} filters={filters} onSort={(sort) => navigate({ page: 'events', ...filters, sort })} />
      </section>
    </>
  );
}
