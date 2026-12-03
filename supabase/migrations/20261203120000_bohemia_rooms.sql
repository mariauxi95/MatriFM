-- Bohemia room plan and who has already paid for the stay.
--
-- bohemia_rooms     which room an invitation sleeps in (one row per invitation).
--                   Admins edit it; the planner can read it.
-- bohemia_payments  a row exists once the invitation has transferred the payment for the stay.
--                   Money, so admins only: the planner gets no policy and never sees it.

create table if not exists public.bohemia_rooms (
  household_id uuid primary key references public.households (id) on delete cascade,
  room_id text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.bohemia_payments (
  household_id uuid primary key references public.households (id) on delete cascade,
  paid_at timestamptz not null default now()
);

alter table public.bohemia_rooms enable row level security;
alter table public.bohemia_payments enable row level security;

drop policy if exists bohemia_rooms_select on public.bohemia_rooms;
create policy bohemia_rooms_select on public.bohemia_rooms
  for select to authenticated using (public.is_admin() or public.is_planner());

drop policy if exists bohemia_rooms_write on public.bohemia_rooms;
create policy bohemia_rooms_write on public.bohemia_rooms
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists bohemia_payments_all on public.bohemia_payments;
create policy bohemia_payments_all on public.bohemia_payments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.bohemia_rooms to authenticated;
grant select, insert, update, delete on public.bohemia_payments to authenticated;

notify pgrst, 'reload schema';
