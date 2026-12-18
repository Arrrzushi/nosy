import { BadMigration, type File } from './engine/platform.ts';
import { look, mend } from './engine/run.ts';

type Ask = { id: number; job: 'look' | 'mend'; files: File[]; fine: string[] };
/** One job at a time: two databases at once is too much for a phone. */
let line: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Ask>) => {
  line = line.then(async () => {
    try { postMessage({ id: data.id, ok: await (data.job === 'look' ? look : mend)(data.files, data.fine) }); }
    catch (e) { postMessage({ id: data.id, error: (e as Error).message, file: e instanceof BadMigration ? e.file : undefined }); }
  });
};
