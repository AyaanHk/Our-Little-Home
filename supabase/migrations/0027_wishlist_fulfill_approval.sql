-- =============================================================================
-- 0027: Secret Wishlist fulfillment approval flow & irreversible completion
-- Mirrors 0007's Little Wish resolve-approval pattern:
--   1. Adds fulfill_requested_by, fulfill_requested_at, fulfilled_at columns.
--   2. Removes direct partner got_it updates so a revealed wish can only be
--      marked fulfilled via request_wishlist_fulfill() -> respond_wishlist_fulfill().
--   3. Once approved (got_it = true), completion is permanent and irreversible.
--   4. Preserves all 0025 rules (24h edit/delete windows, edit lock on reveal,
--      irreversible reveal).
-- Single atomic transaction, safe and idempotent. Does not touch 0001-0026.
-- =============================================================================
begin;

alter table public.wishlist_items
  add column if not exists fulfill_requested_by uuid references auth.users,
  add column if not exists fulfill_requested_at timestamptz,
  add column if not exists fulfilled_at timestamptz;

drop policy if exists "mark revealed wishlist got_it" on public.wishlist_items;

create or replace function public.wishlist_items_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.title := btrim(coalesce(new.title, ''));
    new.link := nullif(btrim(coalesce(new.link, '')), '');
    new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
    if current_user = 'authenticated' and auth.uid() is not null then
      new.got_it := false;
      new.fulfill_requested_by := null;
      new.fulfill_requested_at := null;
      new.fulfilled_at := null;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' and auth.uid() is not null then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;

    -- Fulfillment fields only change through the dedicated approval RPCs.
    if coalesce(current_setting('olc.wishlist_fulfill', true), '0') <> '1' then
      if auth.uid() is distinct from old.owner_id then
        raise exception 'Use the wishlist approval actions to mark a wish fulfilled.';
      end if;
      if old.got_it and not new.got_it then
        raise exception 'A completed wish cannot be changed back.';
      end if;
      new.got_it := old.got_it;
      new.fulfill_requested_by := old.fulfill_requested_by;
      new.fulfill_requested_at := old.fulfill_requested_at;
      new.fulfilled_at := old.fulfilled_at;
    end if;

    -- Owner: normalize fields before diffing.
    new.title := btrim(coalesce(new.title, ''));
    new.link := nullif(btrim(coalesce(new.link, '')), '');
    new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');

    -- Irreversible reveal: once revealed, cannot be hidden back.
    if old.revealed and not new.revealed then
      raise exception 'Revealed wishlist items cannot be hidden again.';
    end if;

    -- Content edits allowed only while unrevealed AND within 24 hours of adding.
    if new.title is distinct from old.title
       or new.link is distinct from old.link
       or new.note is distinct from old.note
       or new.occasion is distinct from old.occasion then
      if old.revealed then
        raise exception 'Revealed wishlist items cannot be edited.';
      end if;
      if now() > old.created_at + interval '24 hours' then
        raise exception 'Secret wishlist items can only be edited within 24 hours of adding.';
      end if;
    end if;

    return new;
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.link := nullif(btrim(coalesce(new.link, '')), '');
  new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
  return new;
end $$;

drop trigger if exists wishlist_items_guard on public.wishlist_items;
create trigger wishlist_items_guard before insert or update on public.wishlist_items
  for each row execute function public.wishlist_items_guard();

-- Partner (non-owner) asks owner to confirm a revealed wish as fulfilled.
create or replace function public.request_wishlist_fulfill(p_item uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare w record;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  select id, owner_id, revealed, got_it into w
    from public.wishlist_items
   where id = p_item;
  if not found or not w.revealed then
    raise exception 'That wishlist item could not be found.';
  end if;
  if w.owner_id = auth.uid() then
    raise exception 'Only the other person can mark your wish as fulfilled.';
  end if;
  if w.got_it then
    raise exception 'This wish is already completed.';
  end if;

  perform set_config('olc.wishlist_fulfill', '1', true);
  update public.wishlist_items
     set fulfill_requested_by = auth.uid(),
         fulfill_requested_at = now()
   where id = p_item;
  perform set_config('olc.wishlist_fulfill', '0', true);
end $$;

-- Owner approves/declines; requester can cancel their pending request.
create or replace function public.respond_wishlist_fulfill(p_item uuid, p_approve boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare w record;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_approve is null then
    raise exception 'Please choose approve or cancel.';
  end if;
  select id, owner_id, revealed, got_it, fulfill_requested_by into w
    from public.wishlist_items
   where id = p_item;
  if not found or not w.revealed then
    raise exception 'That wishlist item could not be found.';
  end if;
  if w.got_it then
    raise exception 'A completed wish cannot be changed back.';
  end if;

  if p_approve then
    if w.owner_id <> auth.uid() then
      raise exception 'Only the owner of this wish can approve completion.';
    end if;
    if w.fulfill_requested_by is null then
      raise exception 'No fulfillment request is waiting for approval.';
    end if;
    perform set_config('olc.wishlist_fulfill', '1', true);
    update public.wishlist_items
       set got_it = true,
           fulfilled_at = now(),
           fulfill_requested_by = null,
           fulfill_requested_at = null
     where id = p_item;
    perform set_config('olc.wishlist_fulfill', '0', true);
  else
    if w.owner_id <> auth.uid() and w.fulfill_requested_by is distinct from auth.uid() then
      raise exception 'Not allowed.';
    end if;
    perform set_config('olc.wishlist_fulfill', '1', true);
    update public.wishlist_items
       set fulfill_requested_by = null,
           fulfill_requested_at = null
     where id = p_item;
    perform set_config('olc.wishlist_fulfill', '0', true);
  end if;
end $$;

-- Mode A & B safe explicit privileges
revoke execute on function public.wishlist_items_guard() from public, anon, authenticated;
revoke execute on function
  public.request_wishlist_fulfill(uuid),
  public.respond_wishlist_fulfill(uuid, boolean)
from public, anon;
grant execute on function
  public.request_wishlist_fulfill(uuid),
  public.respond_wishlist_fulfill(uuid, boolean)
to authenticated, service_role;

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
commit;
