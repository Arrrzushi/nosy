/** The same Postgres and the same migrations as on AWS, kept in a folder on this computer. */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PLATFORM, sorted } from '../src/engine/platform.ts';

/** What better-auth, the library behind Amplify's sign-in, keeps about people and their sessions. */
const SIGN_IN = `
alter table auth."user" add column image text, alter column name set not null, alter column email set not null, alter column "emailVerified" set default false;
create table auth.session (id text primary key, "expiresAt" timestamptz not null, token text not null unique, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now(), "ipAddress" text, "userAgent" text, "userId" text not null references auth."user"(id) on delete cascade);
create table auth.account (id text primary key, issuer text, "accountId" text not null, "providerId" text not null, "userId" text not null references auth."user"(id) on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, scope text, password text, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now());
create table auth.verification (id text primary key, identifier text not null, value text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now());
create table auth.jwks (id text primary key, "publicKey" text not null, "privateKey" text not null, "createdAt" timestamptz not null default now(), "expiresAt" timestamptz, alg text, crv text);
create schema amplify;
create table amplify.migrations (name text primary key, checksum text not null, applied_at timestamptz not null default now());
`;

export async function openDatabase(folder: string | null, migrations: string): Promise<PGlite> {
  if (folder) mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = await PGlite.create(folder ? { dataDir: folder } : {});
  const started = (await db.query(`select 1 from information_schema.tables where table_schema = 'amplify' and table_name = 'migrations'`)).rows.length;
  if (!started) await db.transaction(async (tx) => { await tx.exec(PLATFORM); await tx.exec(SIGN_IN); });
  const done = new Map((await db.query<{ name: string; checksum: string }>('select name, checksum from amplify.migrations')).rows.map((r) => [r.name, r.checksum]));
  for (const f of sorted(readdirSync(migrations).filter((n) => n.endsWith('.sql')).map((name) => ({ name, sql: readFileSync(join(migrations, name), 'utf8') })))) {
    const sum = createHash('sha256').update(f.sql).digest('hex'), was = done.get(f.name);
    if (was === sum) continue;
    if (was) throw new Error(`${f.name} was changed after it was applied. Write a new migration instead.`);
    await db.transaction(async (tx) => { await tx.exec(f.sql); await tx.query('insert into amplify.migrations (name, checksum) values ($1, $2)', [f.name, sum]); });
  }
  return db;
}
