import { useSyncExternalStore } from 'react';
import type { Signal } from './emitter';

export function useSignal<T>(signal: Signal<T>): T {
  return useSyncExternalStore(signal.subscribe, signal.get);
}
