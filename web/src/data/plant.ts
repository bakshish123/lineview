import type { Machine, Severity } from './types';

/** A fictional carton plant. Names, speeds and fault codes are invented for the demo. */
const KINDS = [
  { prefix: 'FP', kind: 'Flexo press', ratedSpeed: 11000, unit: 'sheets/h' },
  { prefix: 'DC', kind: 'Die cutter', ratedSpeed: 9000, unit: 'sheets/h' },
  { prefix: 'ST', kind: 'Stripper', ratedSpeed: 8500, unit: 'sheets/h' },
  { prefix: 'FG', kind: 'Folder gluer', ratedSpeed: 60000, unit: 'boxes/h' },
  { prefix: 'IN', kind: 'Inspection', ratedSpeed: 58000, unit: 'boxes/h' },
  { prefix: 'PK', kind: 'Case packer', ratedSpeed: 1400, unit: 'cases/h' },
];
const LINES = ['Line A', 'Line B', 'Line C', 'Line D'];

export const PLANT: Machine[] = LINES.flatMap((line, l) =>
  KINDS.map(({ prefix, kind, ratedSpeed, unit }) => ({
    id: `${prefix.toLowerCase()}-${l + 1}`,
    name: `${prefix}-${l + 1}`,
    kind,
    line,
    ratedSpeed,
    unit,
  })),
);

export const TEMPLATES: Record<Severity, { code: string; message: string }[]> = {
  info: [
    { code: 'JOB-START', message: 'Job started' },
    { code: 'JOB-END', message: 'Job finished, counter reset' },
    { code: 'SETUP', message: 'Setup started for next job' },
    { code: 'RESUME', message: 'Machine back to running' },
    { code: 'STOP-OP', message: 'Stopped by operator' },
  ],
  warning: [
    { code: 'VIB-HIGH', message: 'Vibration above normal band' },
    { code: 'TEMP-HIGH', message: 'Drive temperature rising' },
    { code: 'GLUE-LOW', message: 'Glue tank below 15%' },
    { code: 'FEED-SLOW', message: 'Feeder slower than upstream machine' },
    { code: 'INK-VISC', message: 'Ink viscosity outside target' },
  ],
  fault: [
    { code: 'JAM-01', message: 'Sheet jam at infeed' },
    { code: 'GRD-OPEN', message: 'Safety guard opened while running' },
    { code: 'DRV-OT', message: 'Main drive over temperature' },
    { code: 'REG-LOST', message: 'Print registration lost' },
    { code: 'SRV-ERR', message: 'Servo axis following error' },
  ],
};
