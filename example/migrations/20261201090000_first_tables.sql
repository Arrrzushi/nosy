-- Sunday Clinic: a made-up health app, written the way a coding agent in a hurry writes one.
create table public.profiles (
  id text primary key default auth.uid() references auth."user"(id) on delete cascade,
  full_name text not null,
  phone text,
  role text not null default 'patient' check (role in ('patient', 'doctor', 'admin'))
);
alter table public.profiles enable row level security;
create policy "see own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant select, update on public.profiles to authenticated;

create table public.visit_notes (
  id bigint generated always as identity primary key,
  patient_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  note text not null,
  written_on date not null default current_date
);
alter table public.visit_notes enable row level security;
create policy "signed in users can read notes" on public.visit_notes for select to authenticated using (true);
grant select on public.visit_notes to authenticated;

create table public.appointments (
  id bigint generated always as identity primary key,
  patient_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  reason text not null,
  starts_at timestamptz not null default now()
);
alter table public.appointments enable row level security;
create policy "own appointments" on public.appointments for all to authenticated
  using (patient_id = (select auth.uid())) with check (patient_id = (select auth.uid()));
grant select, insert, update, delete on public.appointments to authenticated;

create table public.services (
  id bigint generated always as identity primary key,
  name text not null,
  price integer not null
);
alter table public.services enable row level security;
create policy "everyone sees services" on public.services for select to anon, authenticated using (true);
grant select on public.services to anon, authenticated;
