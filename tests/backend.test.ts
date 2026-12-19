import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase } from '../local/database.ts';
import { LOCAL_KEY, makeServer } from '../local/server.ts';

const report = { app: 'x', open: 2, rooms: 6, tries: 9, shut: false, holes: [{ title: 'a', why: 'b' }] };
describe('the backend, through the real Amplify client', () => {
  let base = '', close = async () => {}; const folder = mkdtempSync(join(tmpdir(), 'nosy-'));
  const person = () => createClient(base, LOCAL_KEY);
  const join_ = async (email: string) => { const c = person(), r = await c.auth.signUp.email({ email, password: 'a long password', name: email.split('@')[0] }); if (r.error) throw r.error; return c; };
  const start = async () => {
    const db = await openDatabase(join(folder, 'db'), 'migrations'), origins: string[] = [], s = await (async () => { const free = await import('node:net').then((n) => new Promise<number>((ok) => { const t = n.createServer().listen(0, '127.0.0.1', () => { const p = (t.address() as AddressInfo).port; t.close(() => ok(p)); }); })); origins.push(`http://127.0.0.1:${free}`); const server = await makeServer({ db, secret: 's'.repeat(64), origins, site: join(folder, 'none') }); await new Promise<void>((ok) => server.listen(free, '127.0.0.1', ok)); return server; })();
    base = origins[0]; close = async () => { s.closeAllConnections(); await new Promise((ok) => s.close(ok)); await db.close(); };
  };
  beforeAll(start); afterAll(async () => { await close(); rmSync(folder, { recursive: true, force: true }); });

  it('keeps an app and its checks for the person who signed in, and nobody else', async () => {
    const asha = await join_('asha@example.com'), ben = await join_('ben@example.com');
    const { data: app, error } = await asha.rpc('keep_check', { p_app: null, p_name: 'Clinic', p_source: null, p_report: report }); expect(error).toBeNull();
    expect((await asha.rpc('my_apps', {})).data).toMatchObject([{ id: app, name: 'Clinic', checks: 1, last: { open: 2, rooms: 6, ways: 1, from: 'site' } }]);
    expect((await ben.rpc('my_apps', {})).data).toEqual([]); expect((await ben.rpc('my_app', { p_app: app })).data).toBeNull();
    expect((await ben.rpc('keep_check', { p_app: app, p_name: '', p_source: null, p_report: report })).error).toBeTruthy();
    expect((await ben.rpc('drop_app', { p_app: app })).data).toBe(false); expect((await ben.rpc('new_build_key', { p_app: app })).error?.code).toBe('42501');
    expect((await person().rpc('my_apps', {})).error?.code).toBe('42501');
  });
  it('lets a build add a check with its key, until a new key is made', async () => {
    const c = await join_('cleo@example.com'), { data: app } = await c.rpc('keep_check', { p_app: null, p_name: 'Shop', p_source: 'https://github.com/cleo/shop/tree/main/apps/web', p_report: report });
    const { data: key } = await c.rpc('new_build_key', { p_app: app }), build = person(), add = (k: unknown) => build.rpc('add_build_check', { p_key: k, p_report: { ...report, open: 0, holes: [] } });
    expect((await add(key)).data).toBe('Shop'); expect((await c.rpc('my_app', { p_app: app })).data).toMatchObject({ checks: [{ from: 'build', open: 0 }, { from: 'site', open: 2 }] });
    expect((await c.rpc('keep_check', { p_app: null, p_name: 'Odd', p_source: 'javascript:alert(1)', p_report: report })).error).toBeTruthy();
    await c.rpc('new_build_key', { p_app: app }); expect((await add(key)).error?.code).toBe('42501'); expect((await add('guess')).error).toBeTruthy();
  });
  it('shares a result by link with someone who has no account', async () => {
    const { data: token } = await person().rpc('save_report', { p_report: report }); expect((await person().rpc('open_report', { p_token: token })).data).toMatchObject({ app: 'x', open: 2 });
  });
  it('turns away a forged sign-in, a wrong password and another site', async () => {
    const call = (h: Record<string, string>) => fetch(`${base}/rest/rpc/my_apps`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: LOCAL_KEY, ...h }, body: '{}' });
    const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    expect((await call({ authorization: `Bearer ${b64({ alg: 'none' })}.${b64({ sub: 'asha', role: 'authenticated' })}.` })).status).toBe(401);
    expect((await call({ origin: 'https://elsewhere.example' })).status).toBe(403); expect((await call({ apikey: 'no' })).status).toBe(401);
    expect((await person().auth.signIn.email({ email: 'asha@example.com', password: 'not the password' })).error).toBeTruthy();
  });
  it('still has everything after the server stops and starts again', async () => {
    await close(); await start(); const asha = person(); expect((await asha.auth.signIn.email({ email: 'asha@example.com', password: 'a long password' })).error).toBeNull();
    expect((await asha.rpc('my_apps', {})).data).toMatchObject([{ name: 'Clinic', checks: 1 }]);
  });
});
