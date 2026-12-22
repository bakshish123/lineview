import type { PlantClient } from '../data/plantClient';
import { RANGES, type Range } from '../lib/route';
import { useSignal } from '../lib/useSignal';
import { Segmented } from '../ui/Segmented';

const OPTIONS = RANGES.map((value) => ({ value, label: `${value} min` }));

export function LiveControls({ client, range, onRange }: { client: PlantClient; range: Range; onRange(range: Range): void }) {
  const paused = useSignal(client.paused);
  return (
    <div className="live-controls">
      <Segmented label="Time shown" value={range} options={OPTIONS} onChange={onRange} />
      <button type="button" className="button" onClick={() => client.setPaused(!paused)}>
        {paused ? 'Resume' : 'Pause'}
      </button>
    </div>
  );
}
