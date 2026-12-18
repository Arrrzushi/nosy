import type { File } from './engine/platform.ts';
import type { Fixed, Look } from './engine/run.ts';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>();
let next = 0;
export class Refused extends Error { file?: string; constructor(message: string, file?: string) { super(message); this.file = file; } }
worker.onmessage = ({ data }) => {
  const w = waiting.get(data.id); waiting.delete(data.id);
  if (data.error) w?.no(new Refused(data.error, data.file)); else w?.yes(data.ok);
};
worker.onerror = (e) => { for (const w of waiting.values()) w.no(new Refused(e.message || 'The database could not start in this browser.')); waiting.clear(); };
function ask<T>(job: 'look' | 'mend', files: File[], fine: string[]): Promise<T> {
  return new Promise((yes, no) => { const id = next++; waiting.set(id, { yes, no }); worker.postMessage({ id, job, files, fine }); });
}
export const lookIn = (files: File[], fine: string[]) => ask<Look>('look', files, fine);
export const mendIt = (files: File[], fine: string[]) => ask<Fixed>('mend', files, fine);
