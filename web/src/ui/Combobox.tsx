import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

interface Props {
  label: string;
  placeholder?: string;
  options: Option[];
  selected: string[];
  onChange(selected: string[]): void;
}

/**
 * Multi-select combobox following the WAI-ARIA 1.2 pattern: focus stays in the input and
 * aria-activedescendant points at the highlighted option.
 */
export function Combobox({ label, placeholder, options, selected, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(-1);

  const matches = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const haystack = `${o.label} ${o.hint ?? ''}`.toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }, [options, text]);

  const optionId = (i: number) => `${id}-option-${i}`;

  const highlight = (i: number) => {
    setActive(i);
    document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' });
  };

  const toggle = (value: string) => {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
    setText('');
  };

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const last = matches.length - 1;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        const down = e.key === 'ArrowDown';
        if (!open) {
          setOpen(true);
          setActive(down ? 0 : last);
        } else if (last >= 0) {
          highlight(down ? (active >= last ? 0 : active + 1) : active <= 0 ? last : active - 1);
        }
        break;
      }
      case 'Enter':
        if (open && matches[active]) {
          e.preventDefault();
          toggle(matches[active].value);
          setActive(-1);
        }
        break;
      case 'Escape':
        if (open || text) e.preventDefault();
        close();
        setText('');
        break;
      case 'Backspace':
        if (!text && selected.length) onChange(selected.slice(0, -1));
        break;
    }
  };

  return (
    <div
      className="combobox"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="combobox-field" onClick={() => input.current?.focus()}>
        {selected.map((value) => {
          const name = options.find((o) => o.value === value)?.label ?? value;
          return (
            <button
              key={value}
              type="button"
              className="token"
              aria-label={`Remove ${name}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(selected.filter((v) => v !== value));
                input.current?.focus();
              }}
            >
              {name}
              <span aria-hidden="true">×</span>
            </button>
          );
        })}
        <input
          ref={input}
          id={id}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
          placeholder={selected.length ? '' : placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(e.target.value ? 0 : -1);
          }}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul id={`${id}-list`} role="listbox" aria-label={label} aria-multiselectable="true" hidden={!open}>
        {open &&
          matches.map((o, i) => (
            <li
              key={o.value}
              id={optionId(i)}
              role="option"
              aria-selected={selected.includes(o.value)}
              data-active={i === active || undefined}
              // Keeps focus in the input so the list doesn't close before the click lands.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => toggle(o.value)}
            >
              <span>{o.label}</span>
              {o.hint && <span className="hint">{o.hint}</span>}
            </li>
          ))}
      </ul>
      {open && !matches.length && (
        <p className="combobox-empty" role="status">
          Nothing matches “{text}”
        </p>
      )}
    </div>
  );
}
