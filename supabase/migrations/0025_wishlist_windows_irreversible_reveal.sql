-- =============================================================================
-- 0025: Secret Wishlist 24h edit/delete windows & irreversible reveal
-- Enforces on public.wishlist_items:
--   1. Edit window: owner may edit title/link/note/occasion only while
--      unrevealed AND within 24 hours of created_at.
--   2. Irreversible reveal: once revealed = true, it cannot be set back to
--      false (even by the owner). Revealing a private item stays allowed
--      at any time (even after 24 hours).
--   3. Delete window: owner may delete only within 24 hours of created_at.
-- Single atomic transaction, safe and idempotent. Does not touch 0001-0024.
-- =============================================================================
begin;

create or replace function public.wishlist_items_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.title := btrim(coalesce(new.title, ''));
    new.link := nullif(btrim(coalesce(new.link, '')), '');
    new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
    return new;
  end if;

  if current_user = 'authenticated' and auth.uid() is not null then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;

    -- Non-owner: may ONLY toggle got_it once revealed (preserves 0023 rule).
    if auth.uid() is distinct from old.owner_id then
      if not old.revealed then
        raise exception 'Hidden wishlist items cannot be updated.';
      end if;
      if new.title is distinct from old.title
         or new.link is distinct from old.link
         or new.note is distinct from old.note
         or new.occasion is distinct from old.occasion
         or new.revealed is distinct from old.revealed then
        raise exception 'You can only mark a revealed wishlist item as got it.';
      end if;
      return new;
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

create or replace function public.wishlist_items_delete_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if current_user = 'authenticated' and auth.uid() is not null then
    if now() > old.created_at + interval '24 hours' then
      raise exception 'Secret wishlist items can only be deleted within 24 hours of adding.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists wishlist_items_delete_guard on public.wishlist_items;
create trigger wishlist_items_delete_guard before delete on public.wishlist_items
  for each row execute function public.wishlist_items_delete_guard();

revoke execute on function
  public.wishlist_items_guard(),
  public.wishlist_items_delete_guard()
from public, anon, authenticated;

grant execute on function
  public.wishlist_items_guard(),
  public.wishlist_items_delete_guard()
to service_role;

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
commit;
