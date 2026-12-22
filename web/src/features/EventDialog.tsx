import { useState, type FormEvent } from 'react';
import type { PlantClient } from '../data/plantClient';
import type { LogEvent } from '../data/types';
import { formatDateTime } from '../lib/format';
import { formatRoute } from '../lib/route';
import { useSignal } from '../lib/useSignal';
import { Dialog } from '../ui/Dialog';
import { toast } from '../ui/toasts';

const NAME_KEY = 'lineview-name';

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Event details, with the acknowledge form when the event is a fault nobody has picked up. */
export function EventDialog({ client, event: initial, onClose }: { client: PlantClient; event: LogEvent; onClose(): void }) {
  const update = useSignal(client.lastUpdate);
  const event = update?.id === initial.id ? update : initial;
  const [by, setBy] = useState(savedName);
  const [note, setNote] = useState('');
  const machine = client.machines[client.indexOf(event.machineId)];
  const canAcknowledge = event.severity === 'fault' && !event.ack;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = by.trim();
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {
      // Only a convenience for next time.
    }
    onClose();
    client.acknowledge(event, { by: name, note: note.trim() }).then(
      () => toast(`${machine?.name ?? 'Fault'} acknowledged`),
      (error: Error) => toast(`${machine?.name ?? 'Fault'} was not acknowledged. ${error.message}.`, 'problem'),
    );
  };

  return (
    <Dialog title={event.message} onClose={onClose}>
      <dl className="facts">
        <dt>Machine</dt>
        <dd>
          <a href={formatRoute({ page: 'machine', id: event.machineId, range: 15 })} onClick={onClose}>
            {machine ? `${machine.name}, ${machine.kind}` : event.machineId}
          </a>
        </dd>
        <dt>Time</dt>
        <dd>{formatDateTime(event.t)}</dd>
        <dt>Code</dt>
        <dd>{event.code}</dd>
        {event.ack && (
          <>
            <dt>Acknowledged</dt>
            <dd>
              {event.ack.by}, {formatDateTime(event.ack.t)}
              {event.ack.note && <span className="note">{event.ack.note}</span>}
            </dd>
          </>
        )}
      </dl>
      {canAcknowledge ? (
        <form onSubmit={submit}>
          <label>
            Your name
            <input value={by} onChange={(e) => setBy(e.target.value)} required maxLength={60} autoComplete="name" />
          </label>
          <label>
            Note for the shift (optional)
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} rows={3} />
          </label>
          <div className="actions">
            <button type="submit" className="button primary">
              Acknowledge
            </button>
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        </div>
      )}
    </Dialog>
  );
}
