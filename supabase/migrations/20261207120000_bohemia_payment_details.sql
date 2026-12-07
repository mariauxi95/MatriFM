-- How much each invitation paid for the Bohemia stay, and where the money is.
--
-- bohemia_accounts   the places the money can sit (Citi, Wise, EQ Bank, Chile, ...). Admins can
--                    rename them and add new ones from the payment dialog.
-- bohemia_payments   gets the amount, its currency and the account. A row still means "paid";
--                    amount and account may stay empty until someone fills them in.
-- Admins only, like the payments table itself: the planner gets no policy on either.

create table if not exists public.bohemia_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now()
);

create unique index if not exists bohemia_accounts_name_key
  on public.bohemia_accounts (lower(btrim(name)));

insert into public.bohemia_accounts (name, created_at)
select v.name, now() + v.pos * interval '1 second'
from (values ('Citi', 0), ('Wise', 1), ('EQ Bank', 2), ('Chile', 3)) as v(name, pos)
where not exists (select 1 from public.bohemia_accounts a where lower(a.name) = lower(v.name));

alter table public.bohemia_payments
  add column if not exists amount numeric(14, 2) check (amount is null or amount >= 0),
  add column if not exists currency text not null default 'USD',
  add column if not exists account_id uuid references public.bohemia_accounts (id) on delete set null;

alter table public.bohemia_payments drop constraint if exists bohemia_payments_currency_check;
alter table public.bohemia_payments
  add constraint bohemia_payments_currency_check check (currency in ('USD', 'CLP', 'CAD', 'EUR'));

alter table public.bohemia_accounts enable row level security;

drop policy if exists bohemia_accounts_all on public.bohemia_accounts;
create policy bohemia_accounts_all on public.bohemia_accounts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.bohemia_accounts to authenticated;

notify pgrst, 'reload schema';
