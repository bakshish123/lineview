import { useMemo, useState } from 'react';
import { LaneStrip } from '../charts/LaneStrip';
import { TimeAxis } from '../charts/TimeAxis';
import type { PlantClient } from '../data/plantClient';
import type { LogEvent } from '../data/types';
import { formatAgo, formatMetric } from '../lib/format';
import { formatRoute, navigate, type Range } from '../lib/route';
import { useSignal } from '../lib/useSignal';
import { StateTag } from '../ui/StateTag';
import { EventDialog } from './EventDialog';
import { LiveControls } from './LiveControls';

export function FloorPage({ client, range }: { client: PlantClient; range: Range }) {
  const readings = useSignal(client.readings);
  const faults = useSignal(client.openFaults);
  const [selected, setSelected] = useState<LogEvent | null>(null);
  const rangeMs = range * 60_000;
  const running = readings.filter((r) => r.state === 'running').length;
  const lines = useMemo(() => {
    const groups = new Map<string, number[]>();
    client.machines.forEach((m, i) => groups.set(m.line, [...(groups.get(m.line) ?? []), i]));
    return [...groups];
  }, [client]);

  return (
    <>
      <div className="page-head">
        <h1>
          {running} of {client.machines.length} machines running
          {faults.length ? `, ${faults.length} ${faults.length === 1 ? 'needs' : 'need'} attention` : ''}
        </h1>
        <LiveControls client={client} range={range} onRange={(r) => navigate({ page: 'floor', range: r }, { replace: true })} />
      </div>

      {faults.length > 0 && (
        <section aria-labelledby="faults-title" className="faults">
          <h2 id="faults-title">Unacknowledged faults</h2>
          <ul>
            {faults.map((fault) => (
              <li key={fault.id}>
                <span className="fault-machine">{client.machineName(fault.machineId)}</span>
                <span className="fault-message">{fault.message}</span>
                <span className="fault-age">{formatAgo(fault.t, client.buffer.lastTime)}</span>
                <button
                  type="button"
                  className="button primary"
                  aria-label={`Acknowledge ${client.machineName(fault.machineId)}: ${fault.message}`}
                  onClick={() => setSelected(fault)}
                >
                  Acknowledge
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="lanes">
        <div className="lane-axis">
          <TimeAxis client={client} rangeMs={rangeMs} />
        </div>
        {lines.map(([line, machines]) => (
          <section key={line} aria-label={line}>
            <h2>{line}</h2>
            <ul>
              {machines.map((m) => {
                const machine = client.machines[m]!;
                const reading = readings[m]!;
                return (
                  <li key={machine.id} className="lane" data-state={reading.state}>
                    <a href={formatRoute({ page: 'machine', id: machine.id, range })}>
                      <span className="lane-name">{machine.name}</span>
                      <span className="lane-kind">{machine.kind}</span>
                    </a>
                    <LaneStrip client={client} machine={m} rangeMs={rangeMs} />
                    <span className="lane-reading">
                      <StateTag state={reading.state} />
                      <span className="lane-speed">
                        {formatMetric('speed', reading.values.speed)} <span className="unit">{machine.unit}</span>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {selected && <EventDialog client={client} event={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
