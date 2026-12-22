import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { cancel, invalidate } from '../lib/frame';
import { palette, type Palette } from '../lib/theme';

export interface Surface {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  colors: Palette;
}

/**
 * Connects a draw function to the shared frame loop. Redraws on resize, theme change, prop
 * change, and whenever something passed to `subscribe` fires. React never renders per tick.
 */
export function useCanvas(
  draw: (surface: Surface) => void,
  subscribe: (redraw: () => void) => () => void,
): RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  const redraw = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    latest.current = draw;
    redraw.current();
  });

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let width = 0;
    let height = 0;
    let visible = true;

    const paint = () => {
      if (!width || !height) return;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      latest.current({ ctx, width, height, colors: palette.get() });
    };
    const request = () => {
      if (visible) invalidate(paint);
    };
    redraw.current = request;

    const resize = new ResizeObserver(([entry]) => {
      width = entry!.contentRect.width;
      height = entry!.contentRect.height;
      request();
    });
    resize.observe(canvas);
    // Lanes scrolled out of view skip drawing entirely.
    const intersect = new IntersectionObserver(([entry]) => {
      visible = entry!.isIntersecting;
      request();
    });
    intersect.observe(canvas);
    const offPalette = palette.subscribe(request);
    const offData = subscribe(request);

    return () => {
      resize.disconnect();
      intersect.disconnect();
      offPalette();
      offData();
      cancel(paint);
      redraw.current = () => {};
    };
  }, [subscribe]);

  return ref;
}
