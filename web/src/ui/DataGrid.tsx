import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface Column<Row> {
  key: string;
  header: string;
  /** A CSS grid track, e.g. "120px" or "minmax(200px, 1fr)". */
  width: string;
  sortable?: boolean;
  render(row: Row): ReactNode;
}

interface Props<Row> {
  label: string;
  columns: Column<Row>[];
  rowCount: number;
  /** Undefined means "not loaded yet" and shows a placeholder row. */
  getRow(index: number): Row | undefined;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?(key: string): void;
  /** Called with the rows about to be shown, so the owner can fetch them. */
  onRange?(from: number, to: number): void;
  onActivate?(row: Row): void;
  rowHeight?: number;
  empty?: ReactNode;
}

const OVERSCAN = 8;

/**
 * Virtualized data grid with full keyboard support (WAI-ARIA grid pattern).
 *
 * Only rows near the viewport are in the DOM, plus the active row wherever it is, so
 * aria-activedescendant always resolves. aria-rowcount and aria-rowindex tell screen
 * readers the real size and position.
 */
export function DataGrid<Row>(props: Props<Row>) {
  const { label, columns, rowCount, getRow, sort, onSort, onRange, onActivate, rowHeight = 40, empty } = props;
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  const [active, setActive] = useState({ row: 0, col: 0 });
  const [focused, setFocused] = useState(false);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => setScroll({ top: el.scrollTop, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  const activeRow = Math.min(active.row, Math.max(rowCount - 1, 0));
  const from = Math.max(0, Math.floor(scroll.top / rowHeight) - OVERSCAN);
  const to = Math.min(rowCount, Math.ceil((scroll.top + scroll.height) / rowHeight) + OVERSCAN);

  useLayoutEffect(() => {
    if (to > from) onRange?.(from, to);
  }, [from, to, onRange]);

  const indices: number[] = [];
  for (let i = from; i < to; i++) indices.push(i);
  if (focused && rowCount && (activeRow < from || activeRow >= to)) indices.push(activeRow);

  const move = (row: number, col: number) => {
    const nextRow = Math.min(Math.max(row, 0), rowCount - 1);
    setActive({ row: nextRow, col: Math.min(Math.max(col, 0), columns.length - 1) });
    const el = viewport.current!;
    const body = el.clientHeight - rowHeight; // The sticky header covers one row.
    const top = nextRow * rowHeight;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowHeight > el.scrollTop + body) el.scrollTop = top + rowHeight - body;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || !rowCount) return;
    const page = Math.max(1, Math.floor(scroll.height / rowHeight) - 2);
    const jump = e.ctrlKey || e.metaKey;
    const { col } = active;
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(activeRow + 1, col),
      ArrowUp: () => move(activeRow - 1, col),
      ArrowRight: () => move(activeRow, col + 1),
      ArrowLeft: () => move(activeRow, col - 1),
      PageDown: () => move(activeRow + page, col),
      PageUp: () => move(activeRow - page, col),
      Home: () => move(jump ? 0 : activeRow, 0),
      End: () => move(jump ? rowCount - 1 : activeRow, columns.length - 1),
      Enter: () => {
        const row = getRow(activeRow);
        if (row !== undefined) onActivate?.(row);
      },
    };
    const action = keys[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };

  const template = columns.map((c) => c.width).join(' ');
  const cellId = (row: number, col: number) => `${id}-${row}-${col}`;

  return (
    <div
      ref={viewport}
      className="grid"
      role="grid"
      tabIndex={0}
      aria-label={label}
      aria-rowcount={rowCount + 1}
      aria-colcount={columns.length}
      aria-activedescendant={focused && rowCount ? cellId(activeRow, active.col) : undefined}
      onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      onKeyDown={onKeyDown}
      onFocus={(e) => setFocused(e.target === e.currentTarget)}
      onBlur={() => setFocused(false)}
    >
      <div role="rowgroup" className="grid-head">
        <div role="row" aria-rowindex={1} className="grid-row" style={{ gridTemplateColumns: template, height: rowHeight }}>
          {columns.map((c) => {
            const sorted = sort?.key === c.key;
            return (
              <div
                key={c.key}
                role="columnheader"
                className="grid-cell"
                aria-sort={c.sortable ? (sorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
              >
                {c.sortable ? (
                  <button type="button" onClick={() => onSort?.(c.key)}>
                    {c.header}
                    <span aria-hidden="true" className="sort-mark" data-dir={sorted ? sort.dir : undefined} />
                  </button>
                ) : (
                  c.header
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div role="rowgroup" className="grid-body" style={{ height: rowCount * rowHeight }}>
        {indices.map((i) => {
          const row = getRow(i);
          return (
            <div
              key={i}
              role="row"
              aria-rowindex={i + 2}
              aria-busy={row === undefined || undefined}
              className="grid-row"
              data-active={(focused && i === activeRow) || undefined}
              style={{ gridTemplateColumns: template, height: rowHeight, transform: `translateY(${i * rowHeight}px)` }}
              onClick={() => {
                setActive({ row: i, col: 0 });
                if (row !== undefined) onActivate?.(row);
              }}
            >
              {columns.map((c, col) => (
                <div
                  key={c.key}
                  id={cellId(i, col)}
                  role="gridcell"
                  className="grid-cell"
                  data-active={(focused && i === activeRow && col === active.col) || undefined}
                >
                  {row !== undefined ? c.render(row) : <span className="placeholder" />}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {!rowCount && empty && <div className="grid-empty">{empty}</div>}
    </div>
  );
}
