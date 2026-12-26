create table public.parts (
  id bigint generated always as identity primary key,
  name text not null unique check (name = btrim(name) and char_length(name) between 1 and 80),
  unit text not null default 'piece' check (unit = btrim(unit) and char_length(unit) between 1 and 20),
  quantity numeric(10, 2) not null default 0 constraint enough_stock check (quantity >= 0)
);

-- A log. Rows are added, never changed. A mistake is fixed by adding the opposite.
create table public.stock_moves (
  -- Made by the browser, so that sending the same move twice counts once.
  id uuid primary key,
  part_id bigint not null references public.parts (id),
  -- The line stays when the owner deletes an old job. Without it, the log would no longer add up to the stock.
  job_id bigint references public.jobs (id) on delete set null,
  -- Below zero means taken from the shelf. The range also refuses 0 and NaN.
  change numeric(10, 2) not null check (abs(change) between 0.01 and 100000),
  created_at timestamptz not null default now()
);

-- The row lock makes two people taking the last part wait for each other.
create function public.apply_stock_move() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.parts set quantity = quantity + new.change where id = new.part_id;
  return null;
end;
$$;
create trigger apply_stock_move after insert on public.stock_moves
  for each row execute function public.apply_stock_move();

alter table public.parts enable row level security;
alter table public.stock_moves enable row level security;

grant select, insert (name, unit), update (name, unit) on public.parts to authenticated;
grant select, insert (id, part_id, job_id, change) on public.stock_moves to authenticated;

create policy "Managers use parts" on public.parts for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy "Managers use stock moves" on public.stock_moves for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
