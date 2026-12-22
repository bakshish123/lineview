import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Severity } from '../data/types';
import { DataGrid } from './DataGrid';
import { SeverityTag } from './StateTag';

interface Row {
  id: number;
  severity: Severity;
}
const severity = (i: number): Severity => (i % 9 === 0 ? 'fault' : i % 4 === 0 ? 'warning' : 'info');

const meta: Meta<typeof DataGrid<Row>> = {
  component: DataGrid<Row>,
  args: {
    label: 'Events',
    rowCount: 100_000,
    columns: [
      { key: 'id', header: 'Number', width: '140px', sortable: true, render: (r) => r.id.toLocaleString() },
      { key: 'severity', header: 'Severity', width: '1fr', render: (r) => <SeverityTag severity={r.severity} /> },
    ],
    getRow: (i: number): Row | undefined => ({ id: i + 1, severity: severity(i) }),
    sort: { key: 'id', dir: 'asc' },
  },
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', height: 420 }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof DataGrid<Row>>;

export const HundredThousandRows: Story = {};
export const StillLoading: Story = { args: { getRow: (i) => (i < 5 ? { id: i + 1, severity: 'info' } : undefined) } };
export const Empty: Story = { args: { rowCount: 0, empty: <p>No events match these filters.</p> } };
