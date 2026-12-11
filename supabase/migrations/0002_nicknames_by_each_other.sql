-- =============================================================================
-- 0002: nicknames are chosen by the OTHER person.
-- Run ONCE in a new SQL query, after 0001_init.sql. Nothing is deleted.
-- =============================================================================
begin;

-- Nobody edits a nickname directly any more. It goes through set_nickname() below.
revoke update (nickname) on public.profiles from authenticated;

-- "You can give the other person a nickname, and they can give you one."
create function public.set_nickname(target uuid, new_nickname text) returns void
  language plpgsql security definer set search_path = public as
$$
declare cleaned text := nullif(btrim(coalesce(new_nickname, '')), '');
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if target = auth.uid() then
    raise exception 'Nicknames are chosen by the other person.';
  end if;
  if not exists (select 1 from public.profiles where id = target) then
    raise exception 'No such person.';
  end if;
  if cleaned is not null and char_length(cleaned) > 24 then
    raise exception 'Nicknames can be up to 24 characters.';
  end if;
  update public.profiles set nickname = cleaned where id = target;
end $$;

revoke execute on function public.set_nickname(uuid, text) from public, anon;
grant execute on function public.set_nickname(uuid, text) to authenticated;
grant execute on function public.set_nickname(uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
