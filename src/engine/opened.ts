import type { Spot } from './attack.ts';
import type { Look } from './run.ts';

/** Every private room a stranger got into, counted once. */
export const opened = (l: Look): Spot[] => [...new Map(l.findings.flatMap((f) => [...f.seen, ...f.changed]).filter((s) => l.floors.some((x) => x.table === s.table)).map((s) => [`${s.table}/${s.person}`, s])).values()];
