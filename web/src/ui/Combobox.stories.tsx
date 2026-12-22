import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { PLANT } from '../data/plant';
import { Combobox } from './Combobox';

const options = PLANT.map((m) => ({ value: m.id, label: m.name, hint: `${m.kind}, ${m.line}` }));

const meta = {
  component: Combobox,
  args: { label: 'Machines', placeholder: 'All machines', options, selected: [], onChange: () => {} },
  render: function Render(args) {
    const [selected, setSelected] = useState(args.selected);
    return (
      <div style={{ maxWidth: 420, minHeight: 380 }}>
        <Combobox {...args} selected={selected} onChange={setSelected} />
      </div>
    );
  },
} satisfies Meta<typeof Combobox>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const WithSelection: Story = { args: { selected: ['fp-1', 'dc-2', 'fg-3'] } };
