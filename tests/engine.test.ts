import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BadMigration, open } from '../src/engine/platform.ts';
import { opened } from '../src/engine/opened.ts';
import { look, mend } from '../src/engine/run.ts';

const file = (sql: string, name = '20260101000000_a.sql') => [{ name, sql }];
const folder = (dir: string) => readdirSync(dir).map((name) => ({ name, sql: readFileSync(`${dir}/${name}`, 'utf8') }));
const ids = async (sql: string, fine: string[] = []) => (await look(file(sql), fine)).findings.map((f) => f.id).sort();
const notes = (rest: string) => `create table notes (id bigint generated always as identity primary key, owner_id text not null default auth.uid(), body text not null); ${rest}`;
const OWN = `create policy o on notes for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid())); grant select, insert, update, delete on notes to authenticated;`;

/** After the fix: nothing open, and the owner lost nothing unless told so. */
async function heals(sql: string, lost: string[] = []) {
  const m = await mend(file(sql));
  expect(m.stuck).toEqual([]); expect(m.repairs.length).toBeGreaterThan(0); expect(m.rights.lost).toEqual(lost);
  return m;
}

describe('the copy behaves like an Amplify database', () => {
  it('locks new tables, runs views as the caller and gives nobody new functions', async () => {
    const db = await open(file(`${notes('grant select on notes to authenticated;')} create view v as select * from notes; create function f() returns int language sql as 'select 1';`));
    const one = async (s: string) => (await db.query<any>(s)).rows[0].x;
    expect(await one(`select relrowsecurity x from pg_class where relname = 'notes'`)).toBe(true);
    expect(await one(`select reloptions::text x from pg_class where relname = 'v'`)).toContain('security_invoker=true');
    expect(await one(`select has_function_privilege('anon', 'f()', 'execute') x`)).toBe(false);
    expect(await one(`select pg_typeof(auth.uid())::text x`)).toBe('text');
    await db.close();
  });
  it('names the file that did not run', async () => {
    await expect(look([...file('create table a (id int);'), { name: '20260102000000_b.sql', sql: 'create tabel b ();' }])).rejects.toMatchObject({ file: '20260102000000_b.sql' });
    await expect(look(file('create table n (id int, owner_id uuid references auth."user"(id));'))).rejects.toThrow(/Make the owner column text/);
    await expect(look(file('create extension postgis;'))).rejects.toBeInstanceOf(BadMigration);
  });
});

describe('it stays quiet when an app is safe', () => {
  it('owner-only table', async () => expect(await ids(notes(OWN))).toEqual([]));
  it('no grants at all', async () => expect(await ids(notes(''))).toEqual([]));
  it('a public list nobody can edit', async () => expect(await ids(`create table prices (id serial primary key, name text, price int); create policy r on prices for select using (true); grant select on prices to anon, authenticated;`)).toEqual([]));
  it('posts that are public only when marked public', async () => expect(await ids(notes(`alter table notes add is_public boolean not null default false; create policy r on notes for select to anon, authenticated using (is_public or owner_id = (select auth.uid())); grant select on notes to anon, authenticated;`))).toEqual([]));
  it('a caller-checked function, and a random token', async () => expect(await ids(notes(`${OWN}
    create function mine() returns setof notes language sql security definer set search_path = '' as $$ select * from public.notes where owner_id = auth.uid() $$; grant execute on function mine() to authenticated;`))).toEqual([]));
  it('a chat both sides can read', async () => expect(await ids(`create table dm (id bigint generated always as identity primary key, sender_id text not null default auth.uid(), recipient_id text not null, body text not null);
    create policy r on dm for select to authenticated using ((select auth.uid()) in (sender_id, recipient_id)); create policy w on dm for insert to authenticated with check (sender_id = (select auth.uid())); grant select, insert on dm to authenticated;`)).toEqual([]));
  it('its own database', async () => expect((await look(folder('migrations'))).findings).toEqual([]));
});

describe('it finds each kind of hole and the fix holds', () => {
  it('a rule that only asks for sign-in', async () => {
    const sql = notes(`create policy r on notes for select to authenticated using (true); grant select on notes to authenticated;`);
    expect(await ids(sql)).toEqual(['read:notes']); const m = await heals(sql); expect(m.file.sql).toContain('drop policy "r"');
  });
  it('a loose rule next to a good one needs only the loose one gone', async () => {
    const m = await heals(notes(`${OWN} create policy extra on notes for select to authenticated using (true);`));
    expect(m.repairs[0].sql).toBe('drop policy "extra" on public.notes;');
  });
  it('row security switched off', async () => {
    const sql = notes('alter table notes disable row level security; grant select, insert, update, delete on notes to anon, authenticated;');
    expect(await ids(sql)).toEqual(['change:notes', 'forge:notes', 'read:notes', 'remove:notes']); await heals(sql);
  });
  it('one policy for everything, open to all', async () => { const m = await heals(notes(`create policy x on notes for all using (true) with check (true); grant select, insert, update, delete on notes to anon, authenticated;`)); expect(m.after.findings).toEqual([]); });
  it('giving your row to someone else', async () => {
    const sql = notes(`create policy r on notes for select to authenticated using (owner_id = (select auth.uid())); create policy u on notes for update to authenticated using (owner_id = (select auth.uid())) with check (true); grant select, update on notes to authenticated;`);
    expect(await ids(sql)).toEqual(['forge:notes']); await heals(sql);
  });
  it('a view that skips the rules', async () => { const m = await heals(notes(`${OWN} create view all_notes with (security_invoker = false) as select body from notes; grant select on all_notes to anon, authenticated;`)); expect(m.repairs[0].sql).toContain('security_invoker = true'); });
  it('a function that never asks who is calling', async () => {
    const sql = notes(`${OWN} create function search_notes(p_owner_id text) returns setof notes language sql security definer as $$ select * from public.notes where owner_id = p_owner_id $$; grant execute on function search_notes(text) to anon;`);
    expect(await ids(sql)).toEqual(['function:public.search_notes(text)']); await heals(sql);
  });
  it('a function that changes other people', async () => {
    const sql = notes(`${OWN} create function wipe(p_user_id text) returns void language sql security definer as $$ delete from public.notes where owner_id = p_user_id $$; grant execute on function wipe(text) to authenticated;`);
    expect(await ids(sql)).toEqual(['function:public.wipe(text)']); await heals(sql);
  });
  it('rows that belong to someone through a parent', async () => {
    const sql = `create table orders (id uuid primary key default gen_random_uuid(), customer_id text not null default auth.uid()); create policy o on orders for all to authenticated using (customer_id = (select auth.uid())) with check (customer_id = (select auth.uid())); grant select, insert on orders to authenticated;
      create table order_items (id bigint generated always as identity primary key, order_id uuid not null references orders(id), item text not null); create policy i on order_items for select to authenticated using (true); grant select on order_items to authenticated;`;
    expect(await ids(sql)).toEqual(['read:order_items']); const m = await heals(sql); expect(m.file.sql).toContain('exists (select 1 from public.orders p');
  });
  it('a better role on sign-up', async () => {
    const sql = `create table members (user_id text primary key default auth.uid(), nickname text not null, is_admin boolean not null default false); create policy o on members for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid())); grant select, insert, update on members to authenticated;`;
    expect(await ids(sql)).toEqual(['power:members']); const m = await heals(sql); expect(m.file.sql).toContain('grant insert (user_id, nickname)');
  });
  it('a shared list strangers can edit', async () => {
    const sql = `create table prices (id bigint generated always as identity primary key, name text not null, price int not null); alter table prices disable row level security; grant select, insert, update, delete on prices to anon, authenticated;`;
    expect(await ids(sql)).toEqual(['litter:prices']); await heals(sql);
  });
  it('odd names, checks and types', async () => {
    const sql = `create type mood as enum ('low', 'fine'); create table "Order" (id uuid primary key default gen_random_uuid(), "user_id" text not null, "group" text check (length("group") < 6), stars int not null check (stars between 1 and 5), feel mood not null, tags text[] not null default '{}', extra jsonb, code varchar(6) unique); create policy "r ""all""" on "Order" for select to authenticated using (true); grant select on "Order" to authenticated;`;
    const l = await look(file(sql)); expect(l.skipped).toEqual([]); expect(l.findings.map((f) => f.id)).toEqual(['read:Order']); await heals(sql);
  });
  it('lets you say something is meant to be public', async () => {
    const sql = notes(`create policy r on notes for select using (true); grant select on notes to anon, authenticated;`);
    expect(await ids(sql, ['notes'])).toEqual([]);
  });
});

it('the example app: every hole found, fixed, and tried again', async () => {
  const files = folder('example/migrations'), l = await look(files);
  expect(l.findings.map((f) => f.id).sort()).toEqual(['change:bills', 'forge:bills', 'forge:messages', 'function:public.find_patient(text)', 'join:family_members', 'power:profiles', 'read:messages', 'read:visit_notes', 'view:patient_directory']);
  expect(l.findings.find((f) => f.kind === 'power')!.seen.map((s) => s.table)).toContain('appointments');
  expect(opened(l).length).toBe(36); expect(l.rooms).toBe(42);
  const m = await mend(files);
  expect(m.stuck).toEqual([]); expect(opened(m.after)).toEqual([]); expect(m.rights.lost).toEqual(['call public.find_patient(text)']);
});
