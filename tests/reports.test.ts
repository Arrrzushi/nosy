import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { open } from '../src/engine/platform.ts';

describe('shared reports, as a signed-out visitor', () => {
  let db: PGlite, token = '';
  beforeAll(async () => { db = await open(readdirSync('migrations').map((name) => ({ name, sql: readFileSync(`migrations/${name}`, 'utf8') }))); await db.exec('set role anon'); });
  const call = async (sql: string, a: unknown[]) => Object.values((await db.query<any>(sql, a)).rows[0])[0] as any;
  it('saves and opens with the link', async () => { token = await call('select save_report($1)', [{ holes: [] }]); expect((await call('select open_report($1)', [token])).holes).toEqual([]); });
  it('shows nothing for a wrong link', async () => expect(await call('select open_report($1)', ['00000000-0000-4000-8000-000000000000'])).toBeNull());
  it('cannot be listed or changed', async () => { for (const s of ['select * from reports', 'delete from reports', `insert into reports (report) values ('{}')`]) await expect(db.query(s)).rejects.toThrow(/permission denied/); });
  it('refuses junk', async () => { await expect(db.query('select save_report($1)', [{ hi: 1 }])).rejects.toThrow(/not a report/); await expect(db.query('select save_report($1)', [{ holes: Array.from({ length: 9000 }, (_, i) => `${i}${Math.sin(i)}`) }])).rejects.toThrow(); });
});
