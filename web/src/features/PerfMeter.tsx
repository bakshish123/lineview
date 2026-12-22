import { useEffect, useState } from 'react';
import type { PlantClient } from '../data/plantClient';
import { onFrame } from '../lib/frame';

const WINDOW = 120;

/** Real drawing cost, measured in the page. Toggle with Shift+P. */
export function PerfMeter({ client }: { client: PlantClient }) {
  const [on, setOn] = useState(false);
  const [text, setText] = useState('');

  useEffect(() => {
    const toggle = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea');
      if (e.shiftKey && e.key.toLowerCase() === 'p' && !typing) setOn((v) => !v);
    };
    addEventListener('keydown', toggle);
    return () => removeEventListener('keydown', toggle);
  }, []);

  useEffect(() => {
    if (!on) return;
    const samples: number[] = [];
    let canvases = 0;
    const off = onFrame((stats) => {
      samples.push(stats.drawMs);
      if (samples.length > WINDOW) samples.shift();
      canvases = stats.canvases;
    });
    const timer = setInterval(() => {
      if (!samples.length) return;
      const sorted = [...samples].sort((a, b) => a - b);
      const at = (q: number) => sorted[Math.floor((sorted.length - 1) * q)]!.toFixed(1);
      const points = client.buffer.size * client.machines.length * 3;
      setText(`${canvases} canvases, ${points.toLocaleString()} points held. Draw time: median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms`);
    }, 500);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [on, client]);

  return on ? <output className="perf">{text || 'Measuring'}</output> : null;
}
