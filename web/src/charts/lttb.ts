/**
 * Largest-Triangle-Three-Buckets downsampling (Steinarsson, 2013).
 *
 * Reduces [from, to) of a series to at most `threshold` points while keeping the peaks a
 * plain every-nth-sample approach would drop. Writes chosen indices into `out` (reused
 * between frames) and returns how many were written.
 */
export function lttb(
  x: ArrayLike<number>,
  y: ArrayLike<number>,
  yOffset: number,
  from: number,
  to: number,
  threshold: number,
  out: Int32Array,
): number {
  const n = to - from;
  if (n <= 0) return 0;
  if (n <= threshold || threshold < 3) {
    const count = Math.min(n, out.length);
    for (let i = 0; i < count; i++) out[i] = from + i;
    return count;
  }

  const bucket = (n - 2) / (threshold - 2);
  let written = 0;
  let previous = from;
  out[written++] = previous;

  for (let b = 0; b < threshold - 2; b++) {
    const start = from + 1 + Math.floor(b * bucket);
    const end = from + 1 + Math.floor((b + 1) * bucket);
    const nextEnd = Math.min(from + 1 + Math.floor((b + 2) * bucket), to);

    // The third triangle corner is the average of the next bucket.
    let avgX = 0;
    let avgY = 0;
    const nextCount = nextEnd - end;
    for (let i = end; i < nextEnd; i++) {
      avgX += x[i]!;
      avgY += y[yOffset + i]!;
    }
    avgX /= nextCount;
    avgY /= nextCount;

    const px = x[previous]!;
    const py = y[yOffset + previous]!;
    let best = start;
    let bestArea = -1;
    for (let i = start; i < end; i++) {
      const area = Math.abs((px - avgX) * (y[yOffset + i]! - py) - (px - x[i]!) * (avgY - py));
      if (area > bestArea) {
        bestArea = area;
        best = i;
      }
    }
    out[written++] = best;
    previous = best;
  }

  out[written++] = to - 1;
  return written;
}
