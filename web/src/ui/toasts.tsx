import { Signal } from '../lib/emitter';
import { useSignal } from '../lib/useSignal';

interface Toast {
  id: number;
  text: string;
  tone: 'done' | 'problem';
}

const toasts = new Signal<Toast[]>([]);
let nextId = 1;

export function toast(text: string, tone: Toast['tone'] = 'done'): void {
  const id = nextId++;
  toasts.set([...toasts.get(), { id, text, tone }]);
  setTimeout(() => toasts.set(toasts.get().filter((t) => t.id !== id)), tone === 'done' ? 4000 : 8000);
}

export function Toasts() {
  const items = useSignal(toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <p key={t.id} data-tone={t.tone}>
          {t.text}
        </p>
      ))}
    </div>
  );
}
