-- New tables and functions stay closed until a migration grants access.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres revoke execute on functions from public;

-- The owner adds and removes rows by hand in the dashboard.
create table public.managers (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.managers where user_id = (select auth.uid()));
$$;
grant execute on function public.is_manager() to authenticated;

create table public.workers (
  id bigint generated always as identity primary key,
  name text not null unique check (name = btrim(name) and char_length(name) between 1 and 80),
  active boolean not null default true
);

create type public.job_stage as enum ('Intake', 'Diagnostics', 'Repair', 'Ready', 'Collected');
create sequence public.job_card_number;

create table public.jobs (
  id bigint generated always as identity primary key,
  job_card text not null unique,
  -- 48 random bits. This is the customer's only key, so it must not be guessable.
  tracking_code text not null unique default left(replace(gen_random_uuid()::text, '-', ''), 12),
  plate_number text not null check (plate_number ~ '[A-Za-z0-9]' and char_length(plate_number) <= 15),
  current_status text not null default 'Vehicle received' check (char_length(btrim(current_status)) between 1 and 200),
  current_stage public.job_stage not null default 'Intake',
  worker_id bigint references public.workers (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Also stops a double tap, or two managers, from adding the same car twice.
create unique index one_open_job_per_plate on public.jobs
  (upper(regexp_replace(plate_number, '[^A-Za-z0-9]', '', 'g')))
  where current_stage <> 'Collected';

create function public.stamp_job() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n text;
begin
  if tg_op = 'INSERT' then
    n := nextval('public.job_card_number')::text;
    -- lpad cuts longer text, so the width must grow with the number.
    new.job_card := 'JC-' || to_char(now() at time zone 'Africa/Nairobi', 'YYYY') || '-' || lpad(n, greatest(3, length(n)), '0');
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger stamp_job before insert or update on public.jobs
  for each row execute function public.stamp_job();

alter table public.managers enable row level security;
alter table public.workers enable row level security;
alter table public.jobs enable row level security;

grant select, insert (name), update (name, active) on public.workers to authenticated;
grant select, insert (plate_number, current_status, worker_id),
  update (plate_number, current_status, current_stage, worker_id) on public.jobs to authenticated;

create policy "Managers use workers" on public.workers for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy "Managers use jobs" on public.jobs for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));

-- The only thing a customer can call. One code in, at most one car out.
create function public.track_job(code text)
returns table (job_card text, plate_number text, current_status text, current_stage public.job_stage, assigned_worker text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.job_card, j.plate_number, j.current_status, j.current_stage, w.name, j.updated_at
  from public.jobs j left join public.workers w on w.id = j.worker_id
  where j.tracking_code = lower(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;
grant execute on function public.track_job(text) to anon;
