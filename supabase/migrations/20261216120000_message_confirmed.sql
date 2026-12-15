-- Guests who told us by message that they are coming but have not filled in the RSVP yet.
-- It is a mark on the invitation, not a reply: the guest still sees the normal form, and the
-- moment a real reply arrives it takes over (the mark is only shown while there is no reply).
alter table public.households
  add column if not exists message_confirmed_at timestamptz;

create or replace function public.admin_set_message_confirmed(
  p_id uuid,
  p_confirmed boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.is_admin() then
    raise exception 'not_admin';
  end if;
  update public.households
  set message_confirmed_at = case when p_confirmed then coalesce(message_confirmed_at, now()) else null end
  where id = p_id;
  if not found then
    raise exception 'missing_household';
  end if;
end;
$fn$;

revoke all on function public.admin_set_message_confirmed(uuid, boolean) from public, anon;
grant execute on function public.admin_set_message_confirmed(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
