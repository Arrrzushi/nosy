-- A report is shared by link. The link holds a random token, and the token is the only key.
-- The table is closed to everyone: no grants, no policies. Both doors are functions that ask for the token.
create table public.reports (
  token uuid primary key default gen_random_uuid(),
  report jsonb not null check (jsonb_typeof(report) = 'object' and pg_column_size(report) < 60000),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;

create function public.save_report(p_report jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare t uuid;
begin
  if jsonb_typeof(p_report) <> 'object' or not (p_report ? 'holes') then raise exception 'not a report' using errcode = '22023'; end if;
  -- Old reports clear themselves out, so the free plan never fills up.
  delete from public.reports where created_at < now() - interval '90 days';
  insert into public.reports (report) values (p_report) returning token into t;
  return t;
end $$;

create function public.open_report(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select report || jsonb_build_object('savedAt', created_at) from public.reports where token = p_token
$$;

revoke execute on function public.save_report(jsonb), public.open_report(uuid) from public;
grant execute on function public.save_report(jsonb), public.open_report(uuid) to anon, authenticated;
