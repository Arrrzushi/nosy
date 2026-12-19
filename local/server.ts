#!/usr/bin/env node
/**
 * Nosy with its whole backend on this computer: the site, sign-in, and the database, on one port.
 * It answers the same addresses as an Amplify backend (/auth and /rest/rpc), so the site's code is the same in both places.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { betterAuth } from 'better-auth';
import { toNodeHandler } from 'better-auth/node';
import { jwt } from 'better-auth/plugins';
import { Kysely, PGliteDialect } from 'kysely';
import { openDatabase } from './database.ts';

const ROOT = join(import.meta.dirname, '..');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.data': 'application/octet-stream' };
export const LOCAL_KEY = 'hpk_v1.local';

export async function makeServer(o: { db: PGlite; secret: string; origins: string[]; site?: string }): Promise<Server> {
  const { db } = o, site = o.site ?? join(ROOT, 'dist');
  const auth = betterAuth({
    appName: 'Nosy', baseURL: o.origins[0], basePath: '/auth', secret: o.secret, trustedOrigins: o.origins, telemetry: { enabled: false },
    database: { db: new Kysely<any>({ dialect: new PGliteDialect({ pglite: db }) }).withSchema('auth'), type: 'postgres' },
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    plugins: [jwt({ jwt: { expirationTime: '15m', definePayload: ({ user }) => ({ email: user.email, role: 'authenticated' }) } })],
  });
  const signIn = toNodeHandler(auth);

  /** Calls one database function as the person asking, with the database's own rules switched on. */
  async function rpc(name: string, args: Record<string, unknown>, claims: Record<string, unknown> | null): Promise<unknown> {
    const role = claims ? 'authenticated' : 'anon';
    return db.transaction(async (tx) => {
      const { rows: [fn] } = await tx.query<{ names: string[] | null; types: string[]; may: boolean }>(
        `select p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types, has_function_privilege($2, p.oid, 'execute') as may from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and not p.proretset and p.proname = $1`, [name, role]);
      const names = (fn?.names ?? []).slice(0, fn?.types.length), given = Object.keys(args);
      if (!fn || given.length !== names.length || given.some((g) => !names.includes(g))) throw Object.assign(new Error(`There is no function called ${name} with those inputs.`), { code: 'PGRST202' });
      if (!fn.may) throw Object.assign(new Error(`permission denied for function ${name}`), { code: '42501' });
      const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
      await tx.query(`select set_config('request.jwt.claims', $1, true), set_config('statement_timeout', '8000', true)`, [JSON.stringify(claims ?? { role: 'anon' })]);
      await tx.exec(`set local role ${role}`);
      const values = names.map((n, i) => (fn.types[i] === 'jsonb' && args[n] !== null ? JSON.stringify(args[n]) : args[n]));
      const { rows } = await tx.query<{ out: unknown }>(`select to_jsonb(public.${q(name)}(${names.map((n, i) => `${q(n)} => $${i + 1}::${fn.types[i]}`).join(', ')})) as out`, values, { serializers: { 3802: String, 114: String } });
      return rows[0]?.out ?? null;
    });
  }

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const reply = (code: number, body: string | Buffer, type = 'application/json', more: Record<string, string> = {}) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', ...more }); res.end(body); };
    const refuse = (code: number, message: string, name = '') => reply(code, JSON.stringify({ code: name, message, details: null, hint: null }));
    try {
      // A page on another site must not be able to borrow this address by renaming itself.
      if (!o.origins.some((x) => new URL(x).host === req.headers.host)) return refuse(421, 'Not served here.');
      if (url.pathname.startsWith('/auth/')) return await signIn(req, res);
      const call = /^\/rest\/rpc\/(\w{1,60})$/.exec(url.pathname);
      if (call) {
        if (req.method !== 'POST') return refuse(405, 'Use POST.');
        if (req.headers.origin && !o.origins.includes(req.headers.origin)) return refuse(403, 'Not from this page.');
        if (req.headers.apikey !== LOCAL_KEY) return refuse(401, 'Missing key.', 'invalid_credential');
        let claims: Record<string, unknown> | null = null; const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
        if (bearer) { claims = (await auth.api.verifyJWT({ body: { token: bearer } })).payload as Record<string, unknown> | null; if (!claims?.sub) return refuse(401, 'Sign in again.', 'invalid_credential'); }
        let args: Record<string, unknown>;
        try { args = JSON.parse((await body(req)) || '{}'); if (!args || typeof args !== 'object' || Array.isArray(args)) throw 0; } catch { return refuse(400, 'That is not JSON.'); }
        try { return reply(200, JSON.stringify(await rpc(call[1], args, claims)), 'application/json', { 'cache-control': 'no-store' }); }
        catch (e) { const c = (e as { code?: string }).code ?? ''; return refuse(c === '42501' ? (claims ? 403 : 401) : c === 'PGRST202' ? 404 : c ? 400 : 500, c ? (e as Error).message : 'Something broke.', c); }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405, 'Not allowed.');
      return await page(url.pathname, reply);
    } catch (e) { console.error(e); if (!res.headersSent) refuse(500, 'Something broke.'); else res.end(); }
  });

  async function page(path: string, reply: (code: number, body: string | Buffer, type?: string, more?: Record<string, string>) => void) {
    let file: string; try { file = join(site, normalize(decodeURIComponent(path))); } catch { return reply(404, 'Nothing here.', 'text/plain'); }
    if (file.startsWith(site + sep) && extname(file) && existsSync(file)) return reply(200, await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream', { 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (extname(path)) return reply(404, 'Nothing here.', 'text/plain');
    return reply(200, await readFile(join(site, 'index.html')), TYPES['.html'], { 'cache-control': 'no-cache' });
  }
}

async function body(req: IncomingMessage): Promise<string> { let s = ''; for await (const part of req) { s += part; if (s.length > 200_000) throw new Error('too big'); } return s; }

function keyFile(path: string): string {
  if (existsSync(path)) return readFileSync(path, 'utf8').trim();
  const k = randomBytes(32).toString('hex'); writeFileSync(path, k, { mode: 0o600 }); return k;
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 4175), data = process.env.NOSY_DATA ?? join(ROOT, '.local');
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const db = await openDatabase(join(data, 'db'), join(ROOT, 'migrations'));
  const server = await makeServer({ db, secret: keyFile(join(data, 'signin.key')), origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`] });
  server.listen(port, '127.0.0.1', () => console.log(`Nosy is on http://127.0.0.1:${port}  Its accounts and checks are kept in ${data}`));
  const stop = () => { server.closeAllConnections(); server.close(); void db.close().finally(() => process.exit(0)); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
