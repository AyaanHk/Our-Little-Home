-- Privacy and selfie-rule tests. They run against a scratch Postgres with Supabase's auth/storage schemas
-- stubbed (see tests/README in the project notes). Every check raises an error if it fails.
create schema if not exists t;
drop table if exists t.ids; create table t.ids (name text primary key, id uuid);
grant usage on schema t to authenticated, anon, service_role; grant select on t.ids to authenticated, anon;

create or replace function t.login(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select id::text from t.ids where name = u), true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function t.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
create or replace function t.uid(u text) returns uuid language sql as $$ select id from t.ids where name = u $$;
create or replace function t.n(q text) returns bigint language plpgsql as $$
declare c bigint; begin execute q into c; return c; end $$;
create or replace function t.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
grant execute on all functions in schema t to authenticated, anon, service_role;
alter table storage.objects enable row level security;

do $$
declare a uuid; b uuid; c uuid; q uuid; n bigint; tbl text; sid uuid; exp timestamptz;
begin
  insert into auth.users default values returning id into a; insert into t.ids values ('A', a);
  insert into auth.users default values returning id into b; insert into t.ids values ('B', b);
  insert into auth.users default values returning id into c; insert into t.ids values ('C', c);

  -- setup refuses anything but exactly two accounts
  assert t.fails('select public.setup_two_profiles()'), 'setup should refuse 3 accounts';
  delete from auth.users where id = c;
  perform public.setup_two_profiles();
  assert (select count(*) from public.profiles) = 2, 'two profiles';
  insert into auth.users default values returning id into c; update t.ids set id = c where name = 'C';
  assert t.fails(format('insert into public.profiles(id, role, display_name) values (%L, ''a'', ''x'')', c)), 'third profile must be refused';

  -- 1. Anonymous visitors get nothing from any table
  perform t.logout(); perform set_config('role', 'anon', true);
  for tbl in select tablename from pg_tables where schemaname = 'public' loop
    assert t.fails('select 1 from public.' || tbl) or t.n('select count(*) from public.' || tbl) = 0, 'anon can read ' || tbl;
  end loop;
  perform t.logout();

  -- 2. A signed-in stranger (not one of the two) gets nothing and can write nothing
  perform t.login('C');
  assert t.n('select count(*) from public.app_settings') = 0, 'stranger reads settings';
  assert t.fails('insert into public.notes(kind, body) values (''sweet'', ''hi'')'), 'stranger writes notes';
  assert t.n('select count(*) from public.profiles') = 0, 'stranger reads profiles';
  perform t.logout();

  -- 3. Hidden until both have answered
  insert into public.questions(text) values ('Favourite tiny thing?') returning id into q;
  perform t.login('A'); insert into public.question_answers(question_id, body) values (q, 'tea'); perform t.logout();
  perform t.login('B'); assert t.n('select count(*) from public.question_answers') = 0, 'B saw A answer early'; 
  insert into public.question_answers(question_id, body) values (q, 'toast');
  assert t.n('select count(*) from public.question_answers') = 2, 'B should see both after answering'; perform t.logout();
  perform t.login('A'); assert t.n('select count(*) from public.question_answers') = 2, 'A should see both'; perform t.logout();

  -- 4. Draft wishes, secret wishlist
  perform t.login('A');
  insert into public.notes(kind, body, is_draft) values ('wish', 'draft wish', true);
  insert into public.wishlist_items(title) values ('secret gift');
  assert t.n('select count(*) from public.notes') = 1; perform t.logout();
  perform t.login('B');
  assert t.n('select count(*) from public.notes') = 0, 'B saw a draft';
  assert t.n('select count(*) from public.wishlist_items') = 0, 'B saw secret wishlist'; perform t.logout();
  perform t.login('A'); update public.wishlist_items set revealed = true; perform t.logout();
  perform t.login('B'); assert t.n('select count(*) from public.wishlist_items') = 1, 'revealed item not visible'; perform t.logout();

  -- 5. Letters stay sealed until delivery; countdown function leaks no text
  perform t.login('A');
  insert into public.letters(to_id, body, deliver_at) values (b, 'secret words', now() + interval '1 hour');
  perform t.logout(); perform t.login('B');
  assert t.n('select count(*) from public.letters') = 0, 'B read an undelivered letter';
  assert t.n('select count(*) from public.upcoming_letters()') = 1, 'countdown missing';
  perform t.logout(); update public.letters set deliver_at = now() - interval '1 minute';
  perform t.login('B'); assert t.n('select count(*) from public.letters') = 1, 'delivered letter not readable';
  update public.letters set opened_at = now(); perform t.logout();

  -- 6. Capsules stay sealed until unlock; self capsules are never shared
  perform t.login('A');
  insert into public.capsules("to", body, unlock_at) values ('b', 'for later', now() + interval '2 days');
  insert into public.capsules("to", body, unlock_at) values ('self', 'just me', now() - interval '1 day');
  perform t.logout(); perform t.login('B');
  assert t.n('select count(*) from public.capsules') = 0, 'B read a locked capsule';
  assert t.n('select count(*) from public.upcoming_capsules()') = 1, 'capsule countdown missing'; perform t.logout();
  update public.capsules set unlock_at = now() - interval '1 minute' where "to" = 'b';
  perform t.login('B'); assert t.n('select count(*) from public.capsules') = 1, 'unlocked capsule should show, self capsule should not'; perform t.logout();

  -- 7. Selfies: server-decided 24 hours, two-sided reveal, confirmation rules
  perform t.login('A');
  insert into public.selfies(day, storage_path, image_expires_at, status) values (current_date, a || '/' || current_date || '/a.jpg', now() + interval '30 days', 'confirmed');
  select id, image_expires_at into sid, exp from public.selfies;
  assert (select status from public.selfies where id = sid) = 'pending', 'status must start pending';
  assert exp < now() + interval '25 hours' and exp > now() + interval '23 hours', 'expiry must be 24h, got ' || exp;
  assert t.fails(format('insert into public.selfies(day, storage_path) values (current_date - 1, %L)', b || '/x.jpg')), 'selfie must go to own folder';
  assert t.fails(format('update public.selfies set status = ''confirmed'' where id = %L', sid)), 'cannot confirm own selfie';
  update public.selfies set image_expires_at = now() + interval '90 days' where id = sid;
  assert (select image_expires_at from public.selfies where id = sid) = exp, 'author must not extend expiry';
  perform t.logout();
  insert into storage.objects(bucket_id, name, owner_id) values ('selfies', a || '/' || current_date || '/a.jpg', a);
  perform t.login('B');
  assert t.n('select count(*) from public.selfies') = 0, 'B saw A selfie before posting';
  assert t.n('select count(*) from storage.objects') = 0, 'B opened A file before posting';
  insert into public.selfies(day, storage_path) values (current_date, b || '/' || current_date || '/b.jpg');
  assert t.n('select count(*) from public.selfies') = 2, 'B should see both after posting';
  assert t.n('select count(*) from storage.objects') = 1, 'B should open A file after posting';
  update public.selfies set image_expires_at = now() + interval '90 days' where id = sid;
  assert (select image_expires_at from public.selfies where id = sid) = exp, 'confirmer must not extend expiry';
  update public.selfies set status = 'confirmed', reaction = 'star' where id = sid;
  assert (select status from public.selfies where id = sid) = 'confirmed' and (select confirmed_by from public.selfies where id = sid) = b, 'confirm failed';
  perform t.logout();

  -- 8. After 24 hours: nobody can open the file, even before the cleanup job runs
  update public.selfies set image_expires_at = now() - interval '1 minute' where id = sid;
  perform t.login('B'); assert t.n('select count(*) from storage.objects') = 0, 'expired file still openable by B'; perform t.logout();
  perform t.login('A'); assert t.n('select count(*) from storage.objects') = 0, 'expired file still openable by A'; perform t.logout();

  -- 9. Cleanup job (no signed-in person): row stays, image path cleared, unconfirmed becomes "try again"
  update public.selfies set storage_path = null, image_deleted_at = now() where id = sid;
  assert (select status from public.selfies where id = sid) = 'confirmed', 'confirmed row must survive cleanup';
  update public.selfies set storage_path = null, image_deleted_at = now(), status = 'retry' where author_id = b;
  assert t.n('select count(*) from public.selfies') = 2, 'rows must remain for streaks';
  perform t.login('A'); update public.selfies set status = 'pending', storage_path = a || '/hijack.jpg' where author_id = b; perform t.logout();
  assert (select status from public.selfies where author_id = b) = 'retry' and (select storage_path from public.selfies where author_id = b) is null, 'A must not be able to retake for B';
  perform t.login('B');
  update public.selfies set status = 'pending', storage_path = b || '/' || current_date || '/b2.jpg' where author_id = b;
  assert (select image_expires_at from public.selfies where author_id = b) > now() + interval '23 hours', 'retake gets fresh 24h';
  assert (select image_deleted_at from public.selfies where author_id = b) is null, 'retake clears deleted flag';
  perform t.logout();

  -- 10. First sign-in: time zone saved; "days of us" starts only when BOTH have signed in
  perform t.login('A'); perform public.claim_first_login('Asia/Karachi'); perform t.logout();
  assert (select start_date from public.app_settings) is null, 'start date must wait for both';
  assert (select timezone from public.profiles where id = a) = 'Asia/Karachi', 'time zone saved';
  perform t.login('B'); perform public.claim_first_login('Not/AZone'); perform t.logout();
  assert (select start_date from public.app_settings) is not null, 'start date set once both are in';
  assert (select timezone from public.profiles where id = b) = 'UTC', 'bad time zone ignored';
  perform t.login('C'); assert t.fails('select public.claim_first_login(''UTC'')'), 'stranger cannot claim'; perform t.logout();

  -- 11. People cannot edit what they should not
  perform t.login('A');
  assert t.fails('update public.profiles set role = ''b''') , 'role must be locked';
  assert t.fails(format('update public.profiles set display_name = ''x'' where id = %L', b)) or t.n(format('select count(*) from public.profiles where id = %L and display_name = ''x''', b)) = 0, 'cannot rename the other person';
  insert into public.feelings(to_id, type) values (b, 'hug'); perform t.logout();
  perform t.login('B');
  assert t.fails('update public.feelings set type = ''kiss'''), 'receiver cannot edit the feeling text';
  update public.feelings set seen_at = now(); perform t.logout();

  -- 12. Delete only your own
  perform t.login('A'); insert into public.notes(kind, body) values ('sweet', 'mine'); perform t.logout();
  perform t.login('B'); delete from public.notes where body = 'mine'; perform t.logout();
  assert (select count(*) from public.notes where body = 'mine') = 1, 'B deleted A note';
  perform t.login('A'); delete from public.notes where body = 'mine'; perform t.logout();
  assert (select count(*) from public.notes where body = 'mine') = 0, 'A could not delete own note';

  -- 13. Capsule/letter files in storage follow their row's lock
  insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'capsules/' || a || '/pic.webp', a), ('memories', 'misc/open.webp', a);
  insert into public.capsules(author_id, "to", photo_path, unlock_at) values (a, 'b', 'capsules/' || a || '/pic.webp', now() + interval '1 day');
  perform t.login('B'); assert t.n('select count(*) from storage.objects where bucket_id = ''memories''') = 1, 'locked capsule file leaked'; perform t.logout();
  update public.capsules set unlock_at = now() - interval '1 second' where photo_path is not null;
  perform t.login('B'); assert t.n('select count(*) from storage.objects where bucket_id = ''memories''') = 2, 'unlocked capsule file hidden'; perform t.logout();

  -- 14. The cleanup job's key (service_role) can do its work, whatever the project's automatic-grant setting
  perform set_config('role', 'service_role', true); perform set_config('request.jwt.claim.sub', '', true);
  assert t.n('select count(*) from public.selfies') >= 1, 'service_role cannot read selfies';
  update public.selfies set storage_path = null, image_deleted_at = now() where image_deleted_at is null;
  perform t.logout();

  -- 15. Nicknames: only the OTHER person can set them (0002)
  perform t.login('A'); perform public.set_nickname(b, '  Moonbeam '); perform t.logout();
  assert (select nickname from public.profiles where id = b) = 'Moonbeam', 'A should be able to nickname B (trimmed)';
  perform t.login('A');
  assert t.fails(format('select public.set_nickname(%L, ''me'')', a)), 'cannot nickname yourself';
  assert t.fails(format('select public.set_nickname(%L, repeat(''x'', 25))', b)), 'too-long nickname accepted';
  assert t.fails(format('update public.profiles set nickname = ''hack'' where id = %L', b)), 'direct nickname edits must be blocked';
  assert t.fails(format('update public.profiles set nickname = ''self'' where id = %L', a)), 'direct self nickname edits must be blocked';
  update public.profiles set display_name = 'Sun' where id = a;
  update public.profiles set display_name = 'Hacked' where id = b;
  perform t.logout();
  assert (select display_name from public.profiles where id = a) = 'Sun', 'own display name still editable';
  assert (select display_name from public.profiles where id = b) <> 'Hacked', 'must not rename the other person';
  perform t.login('C'); assert t.fails(format('select public.set_nickname(%L, ''x'')', b)), 'stranger set a nickname'; perform t.logout();
  perform set_config('role', 'anon', true); assert t.fails(format('select public.set_nickname(%L, ''x'')', b)), 'anon set a nickname'; perform t.logout();
  perform t.login('B'); perform public.set_nickname(a, ''); perform t.logout();
  assert (select nickname from public.profiles where id = a) is null, 'empty nickname clears it';

  raise notice 'ALL PRIVACY AND SELFIE-RULE CHECKS PASSED';
end $$;
