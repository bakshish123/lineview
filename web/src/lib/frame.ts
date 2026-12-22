/**
 * One requestAnimationFrame loop for every canvas on the page.
 *
 * Any number of invalidations between two frames collapse into one draw per canvas, all in
 * the same frame, so linked charts never tear. The loop stops when nothing is dirty.
 */
type Draw = () => void;

const dirty = new Set<Draw>();
let scheduled = 0;

export interface FrameStats {
  /** Main-thread milliseconds spent drawing in the last frame that drew. */
  drawMs: number;
  canvases: number;
}

const listeners = new Set<(stats: FrameStats) => void>();

function flush(): void {
  scheduled = 0;
  const batch = [...dirty];
  dirty.clear();
  const started = performance.now();
  for (const draw of batch) draw();
  if (listeners.size) {
    const stats = { drawMs: performance.now() - started, canvases: batch.length };
    for (const listener of listeners) listener(stats);
  }
}

export function invalidate(draw: Draw): void {
  dirty.add(draw);
  scheduled ||= requestAnimationFrame(flush);
}

export function cancel(draw: Draw): void {
  dirty.delete(draw);
}

export function onFrame(listener: (stats: FrameStats) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
