import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { SEVERITIES, STATES } from '../data/types';
import { Dialog } from './Dialog';
import { Segmented } from './Segmented';
import { SeverityTag, StateTag } from './StateTag';
import { toast, Toasts } from './toasts';

const meta = { title: 'ui/Controls' } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Tags: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 12 }}>
      {STATES.map((s) => (
        <StateTag key={s} state={s} />
      ))}
      {SEVERITIES.map((s) => (
        <SeverityTag key={s} severity={s} />
      ))}
    </div>
  ),
};

export const SegmentedControl: Story = {
  render: function Render() {
    const [value, setValue] = useState<number>(15);
    return (
      <div style={{ display: 'flex' }}>
        <Segmented<number> label="Time shown" value={value} onChange={setValue} options={[5, 15, 30].map((v) => ({ value: v, label: `${v} min` }))} />
      </div>
    );
  },
};

export const Modal: Story = {
  render: function Render() {
    const [open, setOpen] = useState(false);
    return (
      <main>
        <button type="button" className="button" onClick={() => setOpen(true)}>
          Open dialog
        </button>
        {open && (
          <Dialog title="Sheet jam at infeed" onClose={() => setOpen(false)}>
            <p>Focus stays inside until this closes, then returns to the button.</p>
          </Dialog>
        )}
      </main>
    );
  },
};

export const ToastMessages: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: 12 }}>
      <button type="button" className="button" onClick={() => toast('FP-1 acknowledged')}>
        Show confirmation
      </button>
      <button type="button" className="button" onClick={() => toast('FP-1 was not acknowledged.', 'problem')}>
        Show problem
      </button>
      <Toasts />
    </div>
  ),
};
