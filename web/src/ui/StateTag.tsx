import type { MachineState, Severity } from '../data/types';
import { SEVERITY_LABEL, STATE_LABEL } from '../lib/format';

/** Color swatch plus word. The swatch shape differs per state so it reads without color. */
export function StateTag({ state }: { state: MachineState }) {
  return (
    <span className="tag" data-state={state}>
      <span className="swatch" aria-hidden="true" />
      {STATE_LABEL[state]}
    </span>
  );
}

const SWATCH: Record<Severity, MachineState> = { info: 'stopped', warning: 'setup', fault: 'fault' };

export function SeverityTag({ severity }: { severity: Severity }) {
  return (
    <span className="tag" data-state={SWATCH[severity]}>
      <span className="swatch" aria-hidden="true" />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}
