import { PGlite, type Extension } from '@electric-sql/pglite';

/**
 * A copy of the parts of an Amplify Gen 3 database that decide who can see what:
 * the anon and authenticated roles, auth.uid() as text, row security switched on
 * for every new table, views that run as the caller, and no default right to call
 * a new function. Source: the aws-amplify skill, backend-auth-grants-rls.md.
 */
export const PLATFORM = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth."user" (id text primary key, name text, email text unique, "emailVerified" boolean default true, "createdAt" timestamptz default now(), "updatedAt" timestamptz default now());
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns text language sql stable as $$ select auth.jwt() ->> 'sub' $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt() ->> 'role', 'anon') $$;
create function auth.email() returns text language sql stable as $$ select auth.jwt() ->> 'email' $$;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges revoke execute on functions from public;
create schema nosy;
create function nosy.new_table() returns event_trigger language plpgsql as $$
declare r record;
begin
  for r in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'public' loop
    execute format('alter table %s enable row level security', r.object_identity);
  end loop;
end $$;
create event trigger nosy_new_table on ddl_command_end when tag in ('CREATE TABLE', 'CREATE TABLE AS') execute function nosy.new_table();
create function nosy.new_view() returns event_trigger language plpgsql as $$
declare r record;
begin
  for r in select * from pg_event_trigger_ddl_commands() where object_type = 'view' and schema_name = 'public' loop
    if not exists (select 1 from pg_class c, unnest(coalesce(c.reloptions, '{}')) o where c.oid = r.objid and o like 'security_invoker=%') then
      execute format('alter view %s set (security_invoker = true)', r.object_identity);
    end if;
  end loop;
end $$;
create event trigger nosy_new_view on ddl_command_end when tag in ('CREATE VIEW') execute function nosy.new_view();
`;

export type File = { name: string; sql: string };
export class BadMigration extends Error {
  file: string;
  constructor(file: string, message: string) { super(message); this.file = file; }
}

const EXTRA: Record<string, () => Promise<Extension>> = {
  pgcrypto: async () => (await import('@electric-sql/pglite/contrib/pgcrypto')).pgcrypto,
  citext: async () => (await import('@electric-sql/pglite/contrib/citext')).citext,
  pg_trgm: async () => (await import('@electric-sql/pglite/contrib/pg_trgm')).pg_trgm,
  'uuid-ossp': async () => (await import('@electric-sql/pglite/contrib/uuid_ossp')).uuid_ossp,
};
const WANTS = /create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)"?[^;]*;/gi;

/** Starts a fresh Postgres and applies the app's migrations in order, one transaction each, as a deploy does. */
export async function open(files: File[]): Promise<PGlite> {
  const extensions: Record<string, Extension> = {};
  for (const f of files) for (const [, name] of f.sql.matchAll(WANTS)) {
    const key = name.toLowerCase();
    if (EXTRA[key]) extensions[key.replace('-', '_')] = await EXTRA[key]();
    else if (key !== 'plpgsql') throw new BadMigration(f.name, `It uses the ${name} extension, which Nosy can't load yet.`);
  }
  const db = await PGlite.create({ extensions });
  await db.exec(PLATFORM);
  for (const f of sorted(files)) {
    try { await db.transaction((tx) => tx.exec(f.sql).then(() => undefined)); }
    catch (e) { await db.close(); throw new BadMigration(f.name, explain((e as Error).message)); }
  }
  return db;
}
export const sorted = (files: File[]) => [...files].sort((a, b) => (a.name < b.name ? -1 : 1));
/** The mistake people make most when they come from another Postgres host. */
function explain(message: string): string {
  const mixed = /incompatible types|foreign key constraint .* cannot be implemented|operator does not exist: (uuid = text|text = uuid)/.test(message);
  return `Postgres says: ${message}.${mixed ? ' On Amplify a user id is text, not uuid. Make the owner column text.' : ''}`;
}
