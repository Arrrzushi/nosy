-- Families share lab results.
create table public.families (
  id bigint generated always as identity primary key,
  owner_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  name text not null
);
alter table public.families enable row level security;
create policy "own family" on public.families for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.families to authenticated;

create table public.family_members (
  family_id bigint not null references public.families(id) on delete cascade,
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  primary key (family_id, user_id)
);
alter table public.family_members enable row level security;
create policy "see own memberships" on public.family_members for select to authenticated using (user_id = (select auth.uid()));
create policy "join a family" on public.family_members for insert to authenticated with check (user_id = (select auth.uid()));
grant select, insert on public.family_members to authenticated;

create table public.lab_results (
  id bigint generated always as identity primary key,
  family_id bigint not null references public.families(id) on delete cascade,
  result text not null
);
alter table public.lab_results enable row level security;
create policy "family reads results" on public.lab_results for select to authenticated
  using (family_id in (select family_id from public.family_members where user_id = (select auth.uid())));
grant select on public.lab_results to authenticated;

-- A list for the front desk.
create view public.patient_directory with (security_invoker = false) as
  select full_name, phone from public.profiles;
grant select on public.patient_directory to authenticated;

-- "Forgot which email you used?"
create function public.find_patient(p_email text) returns table (full_name text, phone text, next_visit text)
language sql stable security definer set search_path = '' as $$
  select p.full_name, p.phone, a.reason from auth."user" u
  join public.profiles p on p.id = u.id left join public.appointments a on a.patient_id = u.id
  where u.email = p_email
$$;
grant execute on function public.find_patient(text) to anon, authenticated;

-- Staff need the full diary.
create policy "staff see every appointment" on public.appointments for select to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('doctor', 'admin')));
