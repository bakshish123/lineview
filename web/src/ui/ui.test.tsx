import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Combobox } from './Combobox';
import { DataGrid } from './DataGrid';

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

const OPTIONS = [
  { value: 'fp-1', label: 'FP-1', hint: 'Flexo press' },
  { value: 'dc-1', label: 'DC-1', hint: 'Die cutter' },
  { value: 'dc-2', label: 'DC-2', hint: 'Die cutter' },
];

function Harness({ onChange }: { onChange(v: string[]): void }) {
  const [selected, setSelected] = useState<string[]>([]);
  return <Combobox label="Machines" options={OPTIONS} selected={selected} onChange={(v) => (setSelected(v), onChange(v))} />;
}

describe('Combobox', () => {
  it('filters, highlights and selects with the keyboard only', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onChange={onChange} />);
    const input = screen.getByRole('combobox', { name: 'Machines' });
    await user.type(input, 'die');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}');
    const active = document.getElementById(input.getAttribute('aria-activedescendant')!);
    expect(active).toHaveTextContent('DC-2');
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith(['dc-2']);
    expect(input).toHaveFocus();
    await user.keyboard('{Backspace}');
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('wraps at the ends and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<Harness onChange={() => {}} />);
    const input = screen.getByRole('combobox');
    await user.click(input);
    await user.keyboard('{ArrowUp}');
    expect(document.getElementById(input.getAttribute('aria-activedescendant')!)).toHaveTextContent('DC-2');
    await user.keyboard('{ArrowDown}');
    expect(document.getElementById(input.getAttribute('aria-activedescendant')!)).toHaveTextContent('FP-1');
    await user.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('says so when nothing matches', async () => {
    render(<Harness onChange={() => {}} />);
    await userEvent.type(screen.getByRole('combobox'), 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “zzz”');
  });
});

describe('DataGrid', () => {
  const setup = (onActivate = vi.fn()) => {
    render(
      <DataGrid
        label="Numbers"
        columns={[
          { key: 'n', header: 'N', width: '1fr', sortable: true, render: (n: number) => n },
          { key: 'sq', header: 'Square', width: '1fr', render: (n: number) => n * n },
        ]}
        rowCount={100_000}
        getRow={(i) => (i === 3 ? undefined : i)}
        sort={{ key: 'n', dir: 'asc' }}
        onActivate={onActivate}
      />,
    );
    return { grid: screen.getByRole('grid'), onActivate };
  };

  it('renders a window of rows but reports the full size', () => {
    const { grid } = setup();
    expect(grid).toHaveAttribute('aria-rowcount', '100001');
    expect(within(grid).getAllByRole('row').length).toBeLessThan(60);
    expect(screen.getByRole('columnheader', { name: 'N' })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('keeps the active row in the DOM when it is far from the viewport', async () => {
    const { grid, onActivate } = setup();
    act(() => grid.focus());
    await userEvent.keyboard('{Control>}{End}{/Control}');
    const active = document.getElementById(grid.getAttribute('aria-activedescendant')!);
    expect(active).toHaveTextContent(String(99_999 ** 2));
    expect(active!.closest('[role=row]')).toHaveAttribute('aria-rowindex', '100001');
    await userEvent.keyboard('{Enter}');
    expect(onActivate).toHaveBeenCalledWith(99_999);
  });

  it('marks rows that have not loaded and does not activate them', async () => {
    const { grid, onActivate } = setup();
    act(() => grid.focus());
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(grid.querySelector('[aria-rowindex="5"]')).toHaveAttribute('aria-busy', 'true');
    expect(onActivate).not.toHaveBeenCalled();
  });
});
