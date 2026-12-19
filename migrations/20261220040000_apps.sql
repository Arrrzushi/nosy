-- People sign in, keep their apps here, and see every check that was ever run on them.
create table public.apps (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- A public GitHub address, when the app came from one. Never the SQL itself.
  source text check (source ~ '^https://github\.com/[^\s]+$' and char_length(source) <= 300),
  created_at timestamptz not null default now()
);
create index apps_owner_idx on public.apps (owner_id, created_at desc);

create table public.checks (
  id bigint generated always as identity primary key,
  app_id uuid not null references public.apps(id) on delete cascade,
  came_from text not null default 'site' check (came_from in ('site', 'build')),
  report jsonb not null check (jsonb_typeof(report) = 'object' and pg_column_size(report) < 60000),
  created_at timestamptz not null default now()
);
create index checks_app_idx on public.checks (app_id, id desc);

alter table public.apps enable row level security;
alter table public.checks enable row level security;
create policy apps_see on public.apps for select to authenticated using (owner_id = (select auth.uid()));
create policy apps_add on public.apps for insert to authenticated with check (owner_id = (select auth.uid()));
create policy apps_drop on public.apps for delete to authenticated using (owner_id = (select auth.uid()));
create policy checks_see on public.checks for select to authenticated using (exists (select 1 from public.apps a where a.id = app_id and a.owner_id = (select auth.uid())));
create policy checks_add on public.checks for insert to authenticated with check (came_from = 'site' and exists (select 1 from public.apps a where a.id = app_id and a.owner_id = (select auth.uid())));
grant select, insert, delete on public.apps to authenticated;
grant select, insert on public.checks to authenticated;

-- A build key lets a build add checks to one app and do nothing else. Only its fingerprint is kept,
-- in a table nobody can read.
create table public.build_keys (
  app_id uuid primary key references public.apps(id) on delete cascade,
  fingerprint bytea not null unique,
  created_at timestamptz not null default now()
);
alter table public.build_keys enable row level security;

create function public.new_build_key(p_app uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from public.apps where id = p_app and owner_id = auth.uid()) then raise exception 'That app is not yours.' using errcode = '42501'; end if;
  insert into public.build_keys (app_id, fingerprint) values (p_app, sha256(convert_to(k, 'UTF8')))
    on conflict (app_id) do update set fingerprint = excluded.fingerprint, created_at = now();
  return k;
end $$;

create function public.add_build_check(p_key text, p_report jsonb) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare a public.apps;
begin
  if jsonb_typeof(p_report -> 'holes') is distinct from 'array' then raise exception 'not a report' using errcode = '22023'; end if;
  select x.* into a from public.build_keys b join public.apps x on x.id = b.app_id where b.fingerprint = sha256(convert_to(p_key, 'UTF8'));
  if a.id is null then raise exception 'That build key does not work any more.' using errcode = '42501'; end if;
  insert into public.checks (app_id, came_from, report) values (a.id, 'build', p_report);
  -- The newest 200 checks of an app are plenty.
  delete from public.checks where app_id = a.id and id not in (select id from public.checks where app_id = a.id order by id desc limit 200);
  return a.name;
end $$;

-- These three run as the person who calls them, so the rules above decide what they see.
create function public.my_apps() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'source', a.source,
    'last', (select c.report - 'holes' || jsonb_build_object('at', c.created_at, 'from', c.came_from, 'ways', case when jsonb_typeof(c.report -> 'holes') = 'array' then jsonb_array_length(c.report -> 'holes') else 0 end) from public.checks c where c.app_id = a.id order by c.id desc limit 1),
    'checks', (select count(*) from public.checks c where c.app_id = a.id)) order by a.created_at desc), '[]'::jsonb)
  from public.apps a
$$;
create function public.my_app(p_app uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'name', a.name, 'source', a.source, 'checks', coalesce((select jsonb_agg(c.report || jsonb_build_object('id', c.id, 'at', c.created_at, 'from', c.came_from) order by c.id desc)
    from (select * from public.checks where app_id = a.id order by id desc limit 50) c), '[]'::jsonb)) from public.apps a where a.id = p_app
$$;
create function public.keep_check(p_app uuid, p_name text, p_source text, p_report jsonb) returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare a uuid := p_app;
begin
  if jsonb_typeof(p_report -> 'holes') is distinct from 'array' then raise exception 'not a report' using errcode = '22023'; end if;
  if a is null then insert into public.apps (name, source) values (btrim(p_name), p_source) returning id into a; end if;
  insert into public.checks (app_id, report) values (a, p_report);
  return a;
end $$;
create function public.drop_app(p_app uuid) returns boolean language sql volatile security invoker set search_path = '' as $$
  with gone as (delete from public.apps where id = p_app returning 1) select exists (select 1 from gone)
$$;

revoke execute on function public.new_build_key(uuid), public.add_build_check(text, jsonb), public.my_apps(), public.my_app(uuid), public.keep_check(uuid, text, text, jsonb), public.drop_app(uuid) from public;
grant execute on function public.new_build_key(uuid), public.my_apps(), public.my_app(uuid), public.keep_check(uuid, text, text, jsonb), public.drop_app(uuid) to authenticated;
grant execute on function public.add_build_check(text, jsonb) to anon, authenticated;
