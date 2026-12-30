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
  -- Phase 3 (section 16) and hardening (section 17). d0 = today in UTC (the server's idea of "today").
  q1 uuid; q2 uuid; q3 uuid; wid uuid; nid uuid; wish uuid; draft uuid; cp uuid;
  gid uuid; soft_id uuid; draft_pic_id uuid; pub_pic_id uuid;
  win_sweet uuid; win_wish uuid; win_draft uuid; win_del uuid;
  -- Phase 4 (section 18) & 0008 audit (section 21)
  sa uuid; sb uuid; goal_id uuid; dd date; brk date; expected int; ps public.pet_state; mood_id uuid;
  streak_json jsonb; star_sum bigint; grat_before int;
  -- Phase 5 (section 22-27): Reach Out, notifications, realtime & audit polish (0009-0015)
  p_id uuid; p_exp uuid; p_del uuid; l_id uuid; v_id uuid; stars_before int;
  snap_json jsonb; play_json jsonb; first_login_before timestamptz;
  -- Phase 6 (section 29 / 24a-24d): Time Capsule & Memories (0017)
  cap_id uuid; cap_self uuid; cap_del uuid; tl_id uuid; cb_id uuid;
  d0 date := (now() at time zone 'utc')::date;
  mon date := date_trunc('week', (now() at time zone 'utc')::date)::date;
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

  -- 10. First sign-in: time zone saved; "days of us" stays fixed at 2026-12-22
  assert (select start_date from public.app_settings) = date '2026-12-22', 'start date must default to 2026-12-22';
  perform t.login('A'); perform public.claim_first_login('Asia/Karachi'); perform t.logout();
  assert (select start_date from public.app_settings) = date '2026-12-22', 'start date must stay 2026-12-22 after first login';
  assert (select timezone from public.profiles where id = a) = 'Asia/Karachi', 'time zone saved';
  perform t.login('B'); perform public.claim_first_login('Not/AZone'); perform t.logout();
  assert (select start_date from public.app_settings) = date '2026-12-22', 'start date must stay 2026-12-22 after both login';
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

  -- 16. Phase 3 (0003): question of the day, answers, weekly reviews, notes, care packages, moods
  -- 16a. Question of the day: same for both, different tomorrow, nothing far away, members only
  assert (select count(*) from public.questions where category in ('gentle', 'fun', 'deep')) >= 150, 'at least 150 seeded questions';
  perform t.login('A'); select x.question_id into q1 from public.todays_question(d0) x; perform t.logout();
  perform t.login('B'); select x.question_id into q2 from public.todays_question(d0) x; perform t.logout();
  assert q1 is not null and q1 = q2, 'both people must get the same question today';
  assert q1 <> q, 'todays_question must skip already-answered questions';
  perform t.login('A');
  select x.question_id into q3 from public.todays_question(d0 + 1) x;
  assert q3 is not null and q3 <> q1, 'tomorrow must get a different question';
  assert t.fails(format('select * from public.todays_question(%L::date)', d0 + 5)), 'a day far away must fail';
  assert t.fails('insert into public.questions(text, category) values (''hi'', ''ours'')'), 'too-short question accepted';
  assert t.fails('insert into public.questions(text, category) values (''What is your favourite cloud?'', ''spooky'')'), 'unknown category accepted';
  insert into public.questions(text, category) values ('What is a tiny thing you noticed about me today?', 'ours');
  perform t.logout();
  assert (select count(*) from public.questions where category = 'ours') = 1, 'own question not saved';
  assert (select count(*) from public.daily_question_assignments where date = d0) = 1, 'exactly one assignment for today';
  perform t.login('C'); assert t.fails(format('select * from public.todays_question(%L::date)', d0)), 'stranger got a question'; perform t.logout();
  perform set_config('role', 'anon', true); assert t.fails(format('select * from public.todays_question(%L::date)', d0)), 'anon got a question'; perform t.logout();

  -- 16b. Answers: hidden until both, nobody edits the other's, final once both answered
  perform t.login('A');
  assert t.fails(format('insert into public.question_answers(question_id, body) values (%L, ''   '')', q1)), 'empty answer accepted';
  insert into public.question_answers(question_id, body) values (q1, 'a cozy answer');
  update public.question_answers set body = 'a cozier answer' where question_id = q1;  -- still allowed: B has not answered yet
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.question_answers where question_id = %L', q1)) = 0, 'B saw A answer before answering (0003)';
  update public.question_answers set body = 'hacked' where question_id = q1;
  insert into public.question_answers(question_id, body) values (q1, 'my answer');
  update public.question_answers set body = 'hacked' where question_id = q1 and author_id = a;
  perform t.logout();
  assert (select body from public.question_answers where question_id = q1 and author_id = a) = 'a cozier answer', 'B edited A answer';
  perform t.login('A');
  assert t.fails(format('update public.question_answers set body = ''changed'' where question_id = %L and author_id = %L', q1, a)), 'answers must be final once both answered';
  assert t.n(format('select count(*) from public.question_answers where question_id = %L', q1)) = 2, 'A should see both answers';
  perform t.logout();
  perform t.login('B'); assert t.n(format('select count(*) from public.question_answers where question_id = %L', q1)) = 2, 'B should see both answers'; perform t.logout();

  -- 16c. Weekly reviews: Mondays only, not in the future, not empty, hidden until both submit, final
  perform t.login('A');
  assert t.fails(format('insert into public.weekly_reviews(week_start, high) values (%L, ''x'')', mon + 1)), 'non-Monday week accepted';
  assert t.fails(format('insert into public.weekly_reviews(week_start, high) values (%L, ''x'')', mon + 14)), 'future week accepted';
  assert t.fails(format('insert into public.weekly_reviews(week_start, high, low, next_week) values (%L, ''  '', null, '''')', mon)), 'empty review accepted';
  assert t.fails(format('insert into public.weekly_reviews(week_start, high) values (%L, repeat(''x'', 601))', mon)), 'too-long review accepted';
  insert into public.weekly_reviews(week_start, high, submitted_at) values (mon, 'a sunny walk', null) returning id into wid;
  assert (select submitted_at from public.weekly_reviews where id = wid) is not null, 'submitted_at must be set by the server';
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.weekly_reviews where week_start = %L', mon)) = 0, 'B saw A review before submitting';
  insert into public.weekly_reviews(week_start, low) values (mon, 'a rainy monday');
  assert t.n(format('select count(*) from public.weekly_reviews where week_start = %L', mon)) = 2, 'B should see both reviews';
  perform t.logout();
  perform t.login('A');
  assert t.n(format('select count(*) from public.weekly_reviews where week_start = %L', mon)) = 2, 'A should see both reviews';
  assert t.fails(format('update public.weekly_reviews set high = ''changed'' where id = %L', wid)), 'reviews must be final';
  perform t.logout();
  assert (select high from public.weekly_reviews where id = wid) = 'a sunny walk', 'review text changed';

  -- 16d. Notes: server-decided status, own photo folder, drafts, wish status by either person
  perform t.login('A');
  insert into public.notes(kind, body, tag, status, is_draft) values ('sweet', 'you made me tea', 'tiny', 'resolved', true) returning id into nid;
  assert (select tag is null and status is null and resolved_at is null and not is_draft from public.notes where id = nid), 'sweet notes carry no tag/status/draft';
  insert into public.notes(kind, body, tag, status, resolved_at) values ('wish', 'more walks please', 'lets_talk', 'resolved', now()) returning id into wish;
  assert (select status = 'open' and resolved_at is null from public.notes where id = wish), 'a wish must start open';
  assert t.fails('insert into public.notes(kind, body) values (''sweet'', ''   '')'), 'empty note accepted';
  assert t.fails(format('insert into public.notes(kind, body, photo_path) values (''sweet'', ''pic'', %L)', 'notes/' || b || '/x.webp')), 'photo in the other person''s folder accepted';
  assert t.fails(format('insert into public.notes(kind, body, photo_path) values (''sweet'', ''pic'', %L)', 'misc/' || a || '/x.webp')), 'photo outside notes/ accepted';
  insert into public.notes(kind, body, photo_path) values ('sweet', 'pic', 'notes/' || a || '/x.webp');
  insert into public.notes(kind, body, is_draft) values ('wish', 'secret draft', true) returning id into draft;
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.notes where id = %L', draft)) = 0, 'B saw A draft (0003)';
  perform public.set_wish_status(wish, 'talked_about');
  assert coalesce(current_setting('olc.status_change', true), '0') = '0', 'status flag leaked after set_wish_status';
  perform t.logout();
  assert (select status from public.notes where id = wish) = 'talked_about', 'B could not mark talked about';
  perform t.login('B');
  perform public.set_wish_status(wish, 'open');
  assert t.fails(format('select public.set_wish_status(%L, ''bogus'')', wish)), 'bogus status accepted';
  assert t.fails(format('select public.set_wish_status(%L, ''resolved'')', draft)), 'status on someone else''s draft accepted';
  assert t.fails(format('select public.set_wish_status(%L, ''resolved'')', nid)), 'status on a sweet note accepted';
  update public.notes set body = 'hacked' where id = wish;  -- not B's note: nothing happens
  perform t.logout();
  assert (select status = 'open' and resolved_at is null and body = 'more walks please' from public.notes where id = wish), 'back to open must clear resolved_at; B must not edit A note';
  perform t.login('A');
  assert t.fails(format('select public.set_wish_status(%L, ''resolved'')', draft)), 'status on own draft accepted';
  update public.notes set status = 'resolved', resolved_at = now() where id = wish;
  assert (select status = 'open' and resolved_at is null from public.notes where id = wish), 'direct status edits must be ignored';
  assert coalesce(current_setting('olc.status_change', true), '0') = '0', 'status flag set outside set_wish_status';
  update public.notes set is_draft = true where id = wish;
  assert (select not is_draft from public.notes where id = wish), 'a shared wish must not become a draft again';
  update public.notes set kind = 'sweet', author_id = b where id = wish;
  assert (select kind = 'wish' and author_id = a from public.notes where id = wish), 'kind and author must not change';
  update public.notes set is_draft = false where id = draft;  -- sharing a draft is allowed
  perform t.logout();
  perform t.login('B'); assert t.n(format('select count(*) from public.notes where id = %L', draft)) = 1, 'shared draft should be visible'; perform t.logout();
  perform t.login('C'); assert t.fails(format('select public.set_wish_status(%L, ''resolved'')', wish)), 'stranger changed a wish'; perform t.logout();

  -- 16e. Care packages: sender writes item + note; receiver may only mark it seen
  perform t.login('A');
  insert into public.feelings(to_id, type, item, note) values (b, 'care-package', 'warm soup', 'get cozy soon') returning id into cp;
  assert t.fails(format('insert into public.feelings(to_id, type, item, note) values (%L, ''care-package'', ''tea'', repeat(''x'', 281))', b)), 'care package note over 280 accepted';
  assert t.fails(format('insert into public.feelings(to_id, type, item) values (%L, ''care-package'', repeat(''x'', 81))', b)), 'care package item over 80 accepted';
  perform t.logout();
  perform t.login('B');
  update public.feelings set seen_at = now() where id = cp;
  assert t.fails(format('update public.feelings set item = ''hacked'' where id = %L', cp)), 'receiver changed the item';
  assert t.fails(format('update public.feelings set note = ''hacked'' where id = %L', cp)), 'receiver changed the note';
  perform t.logout();
  assert (select seen_at is not null and item = 'warm soup' and note = 'get cozy soon' from public.feelings where id = cp), 'care package not stored or seen correctly';

  -- 16f. Moods: orb, weather and battery merge into one row; bad values refused
  perform t.login('A');
  insert into public.moods(day, orb_color, orb_shape, note) values (d0, 'sky', 'flower', 'calm')
    on conflict (author_id, day) do update set orb_color = excluded.orb_color, orb_shape = excluded.orb_shape, note = excluded.note;
  insert into public.moods(day, weather) values (d0, 'rainbow')
    on conflict (author_id, day) do update set weather = excluded.weather;
  insert into public.moods(day, battery, battery_note) values (d0, 40, 'tea please')
    on conflict (author_id, day) do update set battery = excluded.battery, battery_note = excluded.battery_note;
  assert t.n(format('select count(*) from public.moods where author_id = %L and day = %L', a, d0)) = 1, 'mood parts must share one row';
  assert (select orb_color || '/' || orb_shape || '/' || weather || '/' || battery || '/' || note from public.moods where author_id = a and day = d0) = 'sky/flower/rainbow/40/calm', 'partial saves overwrote other parts';
  assert t.fails(format('insert into public.moods(day, orb_color) values (%L, ''red'') on conflict (author_id, day) do update set orb_color = excluded.orb_color', d0)), 'bad colour accepted';
  assert t.fails(format('insert into public.moods(day, orb_shape) values (%L, ''blob'') on conflict (author_id, day) do update set orb_shape = excluded.orb_shape', d0)), 'bad shape accepted';
  assert t.fails(format('insert into public.moods(day, weather) values (%L, ''foggy'') on conflict (author_id, day) do update set weather = excluded.weather', d0)), 'bad weather accepted';
  assert t.fails(format('insert into public.moods(day, battery) values (%L, 101) on conflict (author_id, day) do update set battery = excluded.battery', d0)), 'battery 101 accepted';
  assert t.fails(format('insert into public.moods(day, note) values (%L, repeat(''x'', 141)) on conflict (author_id, day) do update set note = excluded.note', d0)), 'long mood note accepted';
  assert t.fails(format('insert into public.moods(day, orb_color) values (%L, ''sky'')', d0 + 10)), 'a day far away accepted';
  update public.moods set day = d0 - 30 where author_id = a and day = d0;
  assert t.n(format('select count(*) from public.moods where author_id = %L and day = %L', a, d0)) = 1, 'mood day must not change';
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.moods where author_id = %L', a)) = 1, 'B should read A mood';
  update public.moods set orb_color = 'rose' where author_id = a;  -- not B's row: nothing happens
  perform t.logout();
  assert (select orb_color from public.moods where author_id = a and day = d0) = 'sky', 'B changed A mood';

  -- 17. Phase 3 hardening (0004): gratitude kind, no delete on answers/reviews, soft-deleted notes & storage, tightened rules
  -- 17a. gratitude_items.kind: defaults to 'gratitude', accepts 'love' up to 280 chars, rejects invalid kind or >280 chars
  perform t.login('A');
  insert into public.gratitude_items(body) values (repeat('g', 280)) returning id into gid;
  assert (select kind from public.gratitude_items where id = gid) = 'gratitude', 'gratitude_items.kind must default to gratitude';
  insert into public.gratitude_items(body, kind) values (repeat('l', 280), 'love') returning id into gid;
  assert (select kind = 'love' and char_length(body) = 280 from public.gratitude_items where id = gid), '280-char love note must save cleanly';
  assert t.fails('insert into public.gratitude_items(body, kind) values (''hi'', ''bogus'')'), 'invalid gratitude kind accepted';
  assert t.fails('insert into public.gratitude_items(body, kind) values (repeat(''x'', 281), ''love'')'), '281-char love note accepted';
  perform t.logout();

  -- 17b. Final answers and weekly reviews cannot be deleted to rewrite them
  perform t.login('A');
  assert t.fails(format('delete from public.question_answers where question_id = %L and author_id = %L', q1, a)), 'A must not delete own question answer';
  assert t.fails(format('delete from public.weekly_reviews where id = %L', wid)), 'A must not delete own weekly review';
  perform t.logout();
  assert (select count(*) from public.question_answers where question_id = q1 and author_id = a) = 1, 'question answer disappeared';
  assert (select count(*) from public.weekly_reviews where id = wid) = 1, 'weekly review disappeared';

  -- 17c. Soft-deleted notes are hidden from the other member via RLS, while author can still see and restore them
  perform t.login('A');
  insert into public.notes(kind, body) values ('sweet', 'soft delete test') returning id into soft_id;
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.notes where id = %L', soft_id)) = 1, 'B should see published note';
  perform t.logout();
  perform t.login('A');
  update public.notes set deleted_at = now() where id = soft_id;
  assert t.n(format('select count(*) from public.notes where id = %L', soft_id)) = 1, 'A must still see own soft-deleted note for undo';
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.notes where id = %L', soft_id)) = 0, 'B saw a soft-deleted note';
  perform t.logout();
  perform t.login('A');
  update public.notes set deleted_at = null where id = soft_id;
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.notes where id = %L', soft_id)) = 1, 'restored note should be visible to B again';
  perform t.logout();

  -- 17d. Storage policy for notes/ in memories: draft, soft-deleted, and orphan note photos are hidden from the other member
  insert into storage.objects(bucket_id, name, owner_id) values
    ('memories', 'notes/' || a || '/draft-pic.webp', a),
    ('memories', 'notes/' || a || '/pub-pic.webp', a),
    ('memories', 'notes/' || a || '/orphan.webp', a);
  perform t.login('A');
  insert into public.notes(kind, body, is_draft, photo_path) values ('wish', 'draft with pic', true, 'notes/' || a || '/draft-pic.webp') returning id into draft_pic_id;
  insert into public.notes(kind, body, photo_path) values ('sweet', 'published with pic', 'notes/' || a || '/pub-pic.webp') returning id into pub_pic_id;
  assert t.n('select count(*) from storage.objects where bucket_id = ''memories'' and name like ''notes/%''') = 3, 'A should see own note photos';
  perform t.logout();
  perform t.login('B');
  assert t.n('select count(*) from storage.objects where bucket_id = ''memories'' and name like ''notes/%''') = 1, 'B should see only published note photo';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'notes/' || a || '/pub-pic.webp')) = 1, 'B cannot see published note photo';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'notes/' || a || '/draft-pic.webp')) = 0, 'B saw draft note photo';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'notes/' || a || '/orphan.webp')) = 0, 'B saw orphan note photo';
  perform t.logout();
  perform t.login('A');
  update public.notes set deleted_at = now() where id = pub_pic_id;
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'notes/' || a || '/pub-pic.webp')) = 1, 'A should still see own soft-deleted note photo';
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'notes/' || a || '/pub-pic.webp')) = 0, 'B saw soft-deleted note photo';
  perform t.logout();
  perform t.login('A');
  update public.notes set deleted_at = null where id = pub_pic_id;
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'notes/' || a || '/pub-pic.webp')) = 1, 'B should see restored note photo again';
  perform t.logout();

  -- 17e. Tightened DB rules: weekly_reviews lower bound, feelings.type check, feelings.seen_at cannot be reset to NULL
  perform t.login('A');
  assert t.fails(format('insert into public.weekly_reviews(week_start, high) values (%L, ''way back'')', mon - 28)), 'too-old weekly review accepted';
  assert t.fails(format('insert into public.feelings(to_id, type) values (%L, ''bogus'')', b)), 'unknown feeling type accepted';
  perform t.logout();
  perform t.login('B');
  assert t.fails(format('update public.feelings set seen_at = null where id = %L', cp)), 'receiver must not reset seen_at back to null';
  perform t.logout();
  assert (select seen_at is not null from public.feelings where id = cp), 'seen_at was cleared';

  -- 18. Phase 4 (0005): stars engine, Show Up rules, streak + grace day, Our Little World
  -- 18a. Central idempotent star engine
  -- Everything earlier in this file already went through the triggers: each item earned stars exactly once.
  assert (select count(*) from public.star_ledger where user_id = a and reason = 'mood_orb' and ref_table = 'moods') = 1, 'mood orb must award stars exactly once (upserts must not double-award)';
  assert (select count(*) from public.question_answers x
           where (select count(*) from public.star_ledger l where l.reason = 'question_answer' and l.ref_id = x.id and l.user_id = x.author_id) <> 1) = 0, 'every answer must earn stars exactly once';
  assert (select count(*) from public.question_answers) >= 4, 'expected answers from earlier sections';
  assert (select count(*) from public.gratitude_items x
           where (select count(*) from public.star_ledger l where l.reason = 'gratitude' and l.ref_id = x.id and l.user_id = x.author_id) <> 1) = 0, 'every gratitude item must earn stars exactly once';
  assert (select count(*) from public.weekly_reviews x
           where (select count(*) from public.star_ledger l where l.reason = 'weekly_review' and l.ref_id = x.id and l.amount = 15) <> 1) = 0, 'every weekly review must earn 15 stars exactly once';
  assert (select count(*) from public.notes x where not x.is_draft and x.deleted_at is null
           and (select count(*) from public.star_ledger l where l.reason = 'note' and l.ref_id = x.id) > 1) = 0, 'no note may earn stars more than once';
  assert (select count(*) from public.star_ledger where user_id = a and reason = 'note') = 5, 'note stars must cap at 5 per local day';
  assert (select count(*) from public.notes x where x.is_draft
           and exists (select 1 from public.star_ledger l where l.reason = 'note' and l.ref_id = x.id)) = 0, 'drafts must not earn stars';
  assert (select count(*) from public.star_ledger l join public.notes x on x.id = l.ref_id where l.reason = 'note' and x.id = draft) = 1, 'sharing a draft must earn stars once';
  assert (select count(*) from public.events_feed where type = 'feeling' and actor_id = a and payload->>'type' = 'hug') = 1, 'hug must appear in the feed once';
  assert (select count(*) from public.events_feed where type = 'feeling' and payload->>'type' = 'care-package') = 0, 'care packages are not mirrored into events_feed';
  select id into mood_id from public.moods where author_id = a and day = d0;
  assert not public.award_stars(a, 5, 'mood_orb', 'moods', mood_id), 'award_stars must be idempotent';

  perform t.login('B');
  insert into public.moods(day, weather) values (d0, 'sunny');
  assert t.n(format('select count(*) from public.star_ledger where user_id = %L and reason = ''mood_orb''', b)) = 0, 'weather alone must not earn mood orb stars';
  update public.moods set orb_color = 'mint' where author_id = b and day = d0;
  update public.moods set orb_color = 'rose' where author_id = b and day = d0;
  insert into public.moods(day, orb_color) values (d0, 'sky') on conflict (author_id, day) do update set orb_color = excluded.orb_color;
  assert t.n(format('select count(*) from public.star_ledger where user_id = %L and reason = ''mood_orb''', b)) = 1, 'changing the orb again must not double-award';
  assert t.fails(format('insert into public.star_ledger(user_id, amount, reason) values (%L, 999, ''hack'')', b)), 'members must not insert stars directly';
  assert t.fails('update public.star_ledger set amount = 9999'), 'members must not edit stars';
  assert t.fails('delete from public.star_ledger'), 'members must not delete stars';
  assert t.fails(format('insert into public.events_feed(type, actor_id) values (''hack'', %L)', b)), 'members must not write events directly';
  assert t.fails(format('select public.award_stars(%L, 999, ''hack'', null, null)', b)), 'award_stars must not be callable by members';
  assert t.fails(format('select public.emit_event(''hack'', %L)', b)), 'emit_event must not be callable by members';
  assert t.fails('select public.evaluate_room_unlocks()'), 'evaluate_room_unlocks must not be callable by members';
  assert t.fails('select public.pet_settle(true)'), 'pet_settle must not be callable by members';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails(format('select public.award_stars(%L, 999, ''hack'', null, null)', b)), 'award_stars must not be callable by anon';
  perform t.logout();
  assert (select xp from public.pet_state) = (select sum(amount) from public.star_ledger), 'pet xp must equal all stars ever earned';
  assert (select level from public.pet_state) = 1 + (select sum(amount) from public.star_ledger)::int / 250, 'pet level must be 1 + xp / 250';

  -- 18b. Show Up: tighter selfie rules and what a confirmation triggers (scratch DB: start the day fresh)
  delete from public.selfies;
  delete from public.room_unlocks;
  delete from public.events_feed where type in ('selfie_confirmed', 'selfie_retry', 'pet_fed', 'room_unlock');
  update public.pet_state set fullness = 20, happiness = 40, sleepiness = 50, last_fed_at = null, last_pet_at = null, last_played_at = null, accessories = '[]'::jsonb;
  perform t.login('A');
  insert into public.goals(title, target, auto_water) values ('Water the little garden', 3, true) returning id into goal_id;
  assert t.fails(format('insert into public.selfies(day, storage_path) values (%L, %L)', d0 + 5, a || '/' || (d0 + 5) || '/far.jpg')), 'a selfie day far away must fail';
  assert t.fails(format('insert into public.selfies(day, storage_path) values (%L, %L)', d0 - 5, a || '/' || (d0 - 5) || '/old.jpg')), 'a selfie day long ago must fail';
  insert into public.selfies(day, storage_path, pose_prompt) values (d0, a || '/' || d0 || '/a1.jpg', 'peace sign') returning id into sa;
  assert t.fails(format('update public.selfies set pose_prompt = repeat(''x'', 141) where id = %L', sa)) or (select char_length(pose_prompt) from public.selfies where id = sa) <= 140, 'pose prompt over 140 accepted';
  perform t.logout();
  update public.selfies set image_expires_at = now() + interval '1 hour' where id = sa;  -- pretend most of the day has passed
  perform t.login('A');
  update public.selfies set image_expires_at = now() + interval '90 days' where id = sa;
  assert (select image_expires_at from public.selfies where id = sa) = now() + interval '1 hour', 'unchanged storage_path must keep expiry frozen';
  update public.selfies set storage_path = a || '/' || d0 || '/a2.jpg' where id = sa;
  assert (select image_expires_at from public.selfies where id = sa) = now() + interval '24 hours', 'pending retake with a new photo must get a fresh 24h';
  assert (select storage_path from public.selfies where id = sa) = a || '/' || d0 || '/a2.jpg', 'pending retake path not saved';
  assert t.fails(format('update public.selfies set storage_path = %L where id = %L', b || '/' || d0 || '/steal.jpg', sa)), 'retake into the other person''s folder accepted';
  assert t.fails(format('update public.selfies set storage_path = null where id = %L', sa)), 'retake with no photo accepted';
  perform t.logout();

  perform t.login('B');
  assert t.n(format('select count(*) from public.selfies where id = %L', sa)) = 0, 'B saw A selfie before posting (0005)';
  insert into public.selfies(day, storage_path) values (d0, b || '/' || d0 || '/b1.jpg') returning id into sb;
  update public.selfies set status = 'pending', storage_path = b || '/' || d0 || '/hijack.jpg' where id = sa;  -- not B's photo: frozen
  assert (select storage_path from public.selfies where id = sa) = a || '/' || d0 || '/a2.jpg', 'B must not retake A selfie';
  assert t.fails(format('update public.selfies set comment = repeat(''x'', 141) where id = %L', sa)), 'comment over 140 accepted';
  assert t.fails(format('update public.selfies set reaction = repeat(''x'', 33) where id = %L', sa)), 'reaction over 32 accepted';
  update public.selfies set status = 'confirmed', reaction = U&'\1F497', comment = 'hello you' where id = sa;
  perform t.logout();
  assert (select status = 'confirmed' and confirmed_by = b from public.selfies where id = sa), 'B could not confirm A selfie';
  assert (select count(*) from public.star_ledger where user_id = a and reason = 'selfie_confirmed' and ref_table = 'selfies' and ref_id = sa and amount = 15) = 1, 'author must earn 15 stars on confirmation';
  assert (select count(*) from public.star_ledger where user_id = b and reason = 'selfie_confirm_review' and ref_table = 'selfies' and ref_id = sa and amount = 5) = 1, 'confirmer must earn 5 stars';
  assert (select count(*) from public.events_feed where type = 'selfie_confirmed' and actor_id = b and payload->>'author_id' = a::text and payload->>'day' = d0::text) = 1, 'selfie_confirmed event missing';
  assert (select count(*) from public.star_ledger where reason = 'show_up_both') = 0, 'show_up_both awarded before both were confirmed';
  assert (select last_fed_at is null and fullness = 20 from public.pet_state), 'pet fed before both were confirmed';
  assert (select count(*) from public.room_unlocks where item_key = 'cozy_rug') = 1, 'cozy_rug must unlock with the first confirmed selfie';

  -- A asks B for a fresh selfie, B retakes, A confirms: both confirmed today
  perform t.login('A');
  update public.selfies set status = 'retry' where id = sb;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'selfie_retry' and actor_id = a and payload->>'author_id' = b::text) = 1, 'selfie_retry event missing';
  perform t.login('B');
  update public.selfies set status = 'pending', storage_path = b || '/' || d0 || '/b2.jpg' where id = sb;
  perform t.logout();
  perform t.login('A');
  update public.selfies set status = 'confirmed', reaction = U&'\2728' where id = sb;
  perform t.logout();
  assert (select count(*) from public.star_ledger where reason = 'show_up_both' and ref_table = 'selfies_day:' || d0::text and ref_id is null and amount = 10) = 2, 'show_up_both must be awarded once to each person';
  assert (select count(distinct user_id) from public.star_ledger where reason = 'show_up_both') = 2, 'show_up_both must go to both people';
  assert (select last_fed_at is not null and fullness = 55 from public.pet_state), 'pet must be auto-fed when both are confirmed';
  assert (select count(*) from public.events_feed where type = 'pet_fed' and payload->>'source' = 'selfies') = 1, 'pet_fed event missing';
  assert (select progress = 1 and stage = 1 and completed_at is null from public.goals where id = goal_id), 'goals garden must get one water drop';
  assert (select count(*) from public.room_unlocks where item_key = 'cozy_rug') = 1, 'cozy_rug must stay unlocked once';
  assert (select count(*) from public.events_feed where type = 'room_unlock' and payload->>'item_key' = 'cozy_rug') = 1, 'cozy_rug unlock event missing';

  -- Re-running never duplicates
  perform t.login('B'); update public.selfies set reaction = U&'\1F338' where id = sa; perform t.logout();
  update public.selfies set status = 'pending' where id = sb;
  update public.selfies set status = 'confirmed', confirmed_by = a, confirmed_at = now() where id = sb;
  assert not public.award_stars(a, 10, 'show_up_both', 'selfies_day:' || d0::text, null), 'show_up_both must be idempotent';
  assert (select count(*) from public.star_ledger where reason = 'show_up_both') = 2, 'show_up_both duplicated';
  assert (select count(*) from public.star_ledger where reason = 'selfie_confirmed' and ref_id = sb) = 1, 'selfie_confirmed duplicated';
  assert (select count(*) from public.events_feed where type = 'pet_fed' and payload->>'source' = 'selfies') = 1, 'pet fed twice for the same day';
  assert (select progress from public.goals where id = goal_id) = 1, 'garden watered twice for the same day';
  assert (select fullness from public.pet_state) = 55, 'fullness changed on a repeat confirmation';

  -- 18c. Show Up streak + weekly grace day (both confirmed on d0, d0-1, d0-3, d0-4; d0-2 missed)
  foreach dd in array array[d0 - 1, d0 - 3, d0 - 4] loop
    insert into public.selfies(author_id, day, storage_path) values (a, d0 + 1, a || '/seed.jpg') returning id into sid;
    update public.selfies set day = dd, status = 'confirmed', confirmed_by = b, confirmed_at = now() where id = sid;
    insert into public.selfies(author_id, day, storage_path) values (b, d0 + 1, b || '/seed.jpg') returning id into sid;
    update public.selfies set day = dd, status = 'confirmed', confirmed_by = a, confirmed_at = now() where id = sid;
  end loop;
  perform t.login('A');
  n := public.show_up_streak_days();
  assert n = 4, 'one weekly grace day must keep the 4-day streak, got ' || n;
  perform t.logout();
  perform t.login('B'); assert public.show_up_streak_days() = 4, 'B must see the same streak'; perform t.logout();
  -- A second missed day in the same ISO week ends the chain
  if extract(isodow from d0 - 1) <> 1 then brk := d0 - 1; expected := 1; else brk := d0 - 3; expected := 2; end if;
  update public.selfies set status = 'retry' where author_id = a and day = brk;
  perform t.login('A');
  n := public.show_up_streak_days();
  assert n = expected, format('two missed days in one week must end the chain: expected %s, got %s', expected, n);
  perform t.logout();
  update public.selfies set status = 'confirmed', confirmed_by = b, confirmed_at = now() where author_id = a and day = brk;
  perform t.login('C'); assert t.fails('select public.show_up_streak_days()'), 'stranger read the streak'; perform t.logout();
  perform set_config('role', 'anon', true); assert t.fails('select public.show_up_streak_days()'), 'anon read the streak'; perform t.logout();

  -- 18d. Our Little World: pet + room are read-only; actions only through the RPCs
  perform t.login('A');
  assert t.n('select count(*) from public.pet_state') = 1, 'members must read pet_state';
  assert t.fails('update public.pet_state set fullness = 100'), 'members must not update pet_state directly';
  assert t.fails('insert into public.pet_state default values'), 'members must not insert pet_state';
  assert t.fails('insert into public.room_unlocks(item_key) values (''moon_lamp'')'), 'members must not unlock items directly';
  assert t.fails('delete from public.room_unlocks'), 'members must not delete unlocks';
  assert t.fails('select public.interact_pet(''bogus'')'), 'bogus pet action accepted';
  perform t.logout();
  assert t.fails('insert into public.pet_state default values'), 'there must only ever be one pet';
  update public.pet_state set fullness = 30, happiness = 30, sleepiness = 60, last_fed_at = null, last_pet_at = null, last_played_at = null, accessories = '[]'::jsonb;
  perform t.login('A');
  select * into ps from public.interact_pet('pet');
  assert ps.happiness = 40 and ps.last_pet_at is not null, 'pet: happiness +8 (+2 star bonus), got ' || ps.happiness;
  select * into ps from public.interact_pet('pet');
  assert ps.happiness = 48, 'second cuddle: +8 and no repeat stars, got ' || ps.happiness;
  assert t.n(format('select count(*) from public.star_ledger where user_id = %L and reason = ''pet_cuddle''', a)) = 1, 'cuddle stars must be once per day';
  select * into ps from public.interact_pet('feed_snack');
  assert ps.fullness = 55 and ps.happiness = 56 and ps.last_fed_at is not null, format('feed_snack: got fullness %s happiness %s', ps.fullness, ps.happiness);
  select * into ps from public.interact_pet('play');
  assert ps.happiness = 70 and ps.sleepiness = 68 and ps.last_played_at is not null, format('play: got happiness %s sleepiness %s', ps.happiness, ps.sleepiness);
  select * into ps from public.interact_pet('tuck_in');
  assert ps.sleepiness = 48 and ps.happiness = 75, format('tuck_in: got sleepiness %s happiness %s', ps.sleepiness, ps.happiness);
  perform public.interact_pet('feed_snack');
  assert t.n(format('select count(*) from public.star_ledger where user_id = %L and reason = ''pet_fed_snack''', a)) = 1, 'snack stars must be once per day';
  assert t.n(format('select count(*) from public.events_feed where type = ''pet_fed'' and actor_id = %L and payload->>''source'' = ''snack''', a)) = 1, 'snack feed item must be once per day';
  perform t.logout();
  perform t.login('B'); perform public.interact_pet('pet'); perform t.logout();
  perform t.login('C');
  assert t.fails('select public.interact_pet(''pet'')'), 'stranger petted the pet';
  assert t.fails('select public.interact_pet(''feed_snack'')'), 'stranger fed the pet';
  assert t.fails('select public.toggle_pet_accessory(''flower_crown'')'), 'stranger changed accessories';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails('select public.interact_pet(''play'')'), 'anon played with the pet';
  assert t.fails('select public.interact_pet(''tuck_in'')'), 'anon tucked in the pet';
  assert t.fails('select public.toggle_pet_accessory(''flower_crown'')'), 'anon changed accessories';
  perform t.logout();

  -- Accessories: locked until earned, then they toggle on and off
  delete from public.room_unlocks where item_key = 'flower_crown';
  perform t.login('A');
  assert t.fails('select public.toggle_pet_accessory(''flower_crown'')'), 'locked accessory could be worn';
  assert t.fails('select public.toggle_pet_accessory(''top_hat'')'), 'unknown accessory accepted';
  perform t.logout();
  update public.pet_state set level = 10, xp = 2250;
  perform public.evaluate_room_unlocks();  -- pet level 10 unlocks the flower crown
  assert (select count(*) from public.room_unlocks where item_key = 'flower_crown') = 1, 'flower_crown must unlock automatically at pet level 10';
  update public.pet_state
     set xp = (select coalesce(sum(amount), 0)::int from public.star_ledger),
         level = 1 + (select coalesce(sum(amount), 0)::int from public.star_ledger) / 250;
  perform t.login('A');
  select * into ps from public.toggle_pet_accessory('flower_crown');
  assert ps.accessories @> '["flower_crown"]'::jsonb, 'flower_crown not worn';
  select * into ps from public.toggle_pet_accessory('flower_crown');
  assert not ps.accessories @> '["flower_crown"]'::jsonb, 'flower_crown not taken off';
  perform public.toggle_pet_accessory('flower_crown');
  perform t.logout();
  assert (select accessories = '["flower_crown"]'::jsonb from public.pet_state), 'accessories must hold flower_crown once';

  -- Renaming the pet in settings renames pet_state too
  perform t.login('B'); update public.app_settings set pet_name = 'Biscotti'; perform t.logout();
  assert (select name from public.pet_state) = 'Biscotti', 'pet name must follow app_settings';
  perform t.login('B'); update public.app_settings set pet_name = 'Biscuit'; perform t.logout();
  assert (select name from public.pet_state) = 'Biscuit', 'pet name must follow app_settings back';

  -- profiles.skip_pose_prompt: own profile only
  perform t.login('A');
  update public.profiles set skip_pose_prompt = true where id = a;
  update public.profiles set skip_pose_prompt = true where id = b;  -- not A's profile: nothing happens
  perform t.logout();
  assert (select skip_pose_prompt from public.profiles where id = a), 'own skip_pose_prompt not saved';
  assert not (select skip_pose_prompt from public.profiles where id = b), 'A changed B skip_pose_prompt';
  assert (select xp from public.pet_state) = (select sum(amount) from public.star_ledger), 'pet xp must still equal all stars ever earned';

  -- 19. Notes time windows (0006): 15-min edit, 48-hour delete, 24-hour post-delete purge
  perform t.login('A');
  insert into public.notes(kind, body) values ('sweet', 'fresh sweet') returning id into win_sweet;
  insert into public.notes(kind, body, tag) values ('wish', 'fresh wish', 'tiny') returning id into win_wish;
  insert into public.notes(kind, body, is_draft) values ('wish', 'old draft', true) returning id into win_draft;
  update public.notes set body = 'edited within 15m' where id = win_sweet;
  perform t.logout();
  assert (select body from public.notes where id = win_sweet) = 'edited within 15m', 'edit within 15m failed';

  -- Move created_at to 20 minutes ago: edit must fail, wish status & soft-delete must still succeed
  update public.notes set created_at = now() - interval '20 minutes' where id in (win_sweet, win_wish);
  perform t.login('A');
  assert t.fails(format('update public.notes set body = ''too late'' where id = %L', win_sweet)), 'edit after 15m accepted';
  assert t.fails(format('update public.notes set tag = ''medium'' where id = %L', win_wish)), 'wish tag edit after 15m accepted';
  perform public.set_wish_status(win_wish, 'talked_about');
  update public.notes set deleted_at = now() where id = win_sweet;
  perform t.logout();
  assert (select status = 'talked_about' from public.notes where id = win_wish), 'wish status should still change after 15m';
  assert (select deleted_at is not null from public.notes where id = win_sweet), 'soft-delete within 48h failed';

  -- Move created_at to 49 hours ago: both soft-delete and hard DELETE must fail
  update public.notes set created_at = now() - interval '49 hours' where id = win_wish;
  perform t.login('A');
  assert t.fails(format('update public.notes set deleted_at = now() where id = %L', win_wish)), 'soft-delete after 48h accepted';
  assert t.fails(format('delete from public.notes where id = %L', win_wish)), 'hard delete after 48h accepted';
  perform t.logout();

  -- Private draft older than 48h can still be edited and shared (sharing starts fresh clock)
  update public.notes set created_at = now() - interval '72 hours' where id = win_draft;
  perform t.login('A');
  update public.notes set body = 'refined draft', is_draft = false where id = win_draft;
  perform t.logout();
  assert (select not is_draft and created_at > now() - interval '1 minute' from public.notes where id = win_draft), 'sharing draft must start fresh window';

  -- Soft-deleted note stays 24h, then purge_deleted_notes() permanently removes it
  perform t.login('A');
  insert into public.notes(kind, body) values ('sweet', 'to be purged') returning id into win_del;
  update public.notes set deleted_at = now() where id = win_del;
  assert t.fails('select public.purge_deleted_notes()'), 'authenticated must not call purge_deleted_notes';
  perform t.logout();
  update public.notes set deleted_at = now() - interval '23 hours' where id = win_del;
  perform public.purge_deleted_notes();
  assert (select count(*) from public.notes where id = win_del) = 1, 'deleted note purged before 24h';
  update public.notes set deleted_at = now() - interval '25 hours' where id = win_del;
  perform public.purge_deleted_notes();
  assert (select count(*) from public.notes where id = win_del) = 0, 'deleted note not purged after 24h';

  -- 20. Wish resolution ownership, approval flow & finality (0007)
  perform t.login('B');
  assert t.fails(format('select public.set_wish_status(%L, ''resolved'')', wish)), 'non-author must not resolve wish directly';
  perform public.set_wish_status(wish, 'talked_about');
  perform public.request_wish_resolve(wish);
  assert coalesce(current_setting('olc.status_change', true), '0') = '0', 'status flag leaked after request_wish_resolve';
  assert t.fails(format('select public.respond_wish_resolve(%L, true)', wish)), 'non-author must not approve own resolve request';
  perform t.logout();
  assert (select status = 'talked_about' and resolve_requested_by = b and resolve_requested_at is not null from public.notes where id = wish), 'wish must stay talked_about while awaiting author approval';

  -- Requester cancels own request
  perform t.login('B'); perform public.respond_wish_resolve(wish, false); perform t.logout();
  assert (select status = 'talked_about' and resolve_requested_by is null from public.notes where id = wish), 'requester must be able to cancel resolve request';

  -- Author declines a request, then approves a new request
  perform t.login('B'); perform public.request_wish_resolve(wish); perform t.logout();
  perform t.login('A'); perform public.respond_wish_resolve(wish, false); perform t.logout();
  assert (select status = 'talked_about' and resolve_requested_by is null from public.notes where id = wish), 'author decline must clear request without resolving';

  perform t.login('A');
  update public.notes set resolve_requested_by = b where id = wish;
  perform t.logout();
  assert (select resolve_requested_by is null from public.notes where id = wish), 'direct resolve_requested_by edit must be ignored';

  perform t.login('B'); perform public.request_wish_resolve(wish); perform t.logout();
  perform t.login('A'); perform public.respond_wish_resolve(wish, true); perform t.logout();
  assert (select status = 'resolved' and resolved_at is not null and resolve_requested_by is null from public.notes where id = wish), 'author approval must resolve wish and clear request';

  -- Resolved is final: neither A nor B can revert it or request resolve again
  perform t.login('A');
  assert t.fails(format('select public.set_wish_status(%L, ''open'')', wish)), 'author must not revert resolved wish to open';
  assert t.fails(format('select public.set_wish_status(%L, ''talked_about'')', wish)), 'author must not revert resolved wish to talked_about';
  perform t.logout();
  perform t.login('B');
  assert t.fails(format('select public.set_wish_status(%L, ''open'')', wish)), 'non-author must not revert resolved wish';
  assert t.fails(format('select public.request_wish_resolve(%L)', wish)), 'must not request resolve on already resolved wish';
  perform t.logout();

  -- Stranger / anon blocked
  perform t.login('C');
  assert t.fails(format('select public.request_wish_resolve(%L)', draft)), 'stranger requested resolve';
  assert t.fails(format('select public.respond_wish_resolve(%L, true)', draft)), 'stranger responded to resolve';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails(format('select public.request_wish_resolve(%L)', draft)), 'anon requested resolve';
  perform t.logout();

  -- 21. Phase 4 audit & polish (0008): star_total(), show_up_streak_summary(), tz interact_pet, daily caps, pet_name CHECK, per-person weather_window
  -- 21a. star_total(): matches sum(amount) for members; blocked for stranger & anon
  perform t.login('A');
  star_sum := public.star_total();
  assert star_sum = (select coalesce(sum(amount), 0) from public.star_ledger), 'star_total mismatch for A';
  perform t.logout();
  perform t.login('B');
  assert public.star_total() = star_sum, 'star_total mismatch for B';
  perform t.logout();
  perform t.login('C');
  assert t.fails('select public.star_total()'), 'stranger called star_total';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails('select public.star_total()'), 'anon called star_total';
  perform t.logout();

  -- 21b. show_up_streak_summary(): unified with show_up_streak_days(), blocked for stranger & anon
  perform t.login('A');
  streak_json := public.show_up_streak_summary();
  assert (streak_json->>'current')::int = public.show_up_streak_days(), 'summary current must match show_up_streak_days';
  assert (streak_json->>'best')::int >= (streak_json->>'current')::int, 'summary best must be >= current';
  assert jsonb_array_length(streak_json->'recentDays') = 14, 'summary must include 14 recent days';
  perform t.logout();
  perform t.login('C');
  assert t.fails('select public.show_up_streak_summary()'), 'stranger called show_up_streak_summary';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails('select public.show_up_streak_summary()'), 'anon called show_up_streak_summary';
  perform t.logout();

  -- 21c. interact_pet uses profile timezone for daily star key
  perform t.login('A');
  perform public.interact_pet('pet');
  assert exists (
    select 1 from public.star_ledger
     where user_id = a
       and reason = 'pet_cuddle'
       and ref_table = 'day:' || ((now() at time zone 'Asia/Karachi')::date)::text
  ), 'interact_pet must key daily stars on profile timezone';
  perform t.logout();

  -- 21d. pet_name 24-character CHECK constraint
  perform t.login('A');
  assert t.fails('update public.app_settings set pet_name = repeat(''x'', 25)'), 'pet_name > 24 chars accepted';
  assert t.fails('update public.app_settings set pet_name = ''   '''), 'blank pet_name accepted';
  perform t.logout();
  assert t.fails('update public.pet_state set name = repeat(''x'', 25)'), 'pet_state.name > 24 chars accepted';

  -- 21e. Daily star cap (5/local day) for gratitude_items
  select count(*) into grat_before from public.star_ledger where user_id = b and reason = 'gratitude';
  perform t.login('B');
  for expected in 1..7 loop
    insert into public.gratitude_items(body) values ('Thanks #' || expected);
  end loop;
  perform t.logout();
  assert (select count(*) from public.star_ledger where user_id = b and reason = 'gratitude') - grat_before = 5,
    'gratitude stars must cap at 5 per local day';

  -- 21f. Per-person profiles.weather_window
  perform t.login('A');
  update public.profiles set weather_window = '{"enabled": true, "city": "Karachi", "lat": 24.86, "lng": 67.0}'::jsonb where id = a;
  update public.profiles set weather_window = '{"enabled": true, "city": "Hijack"}'::jsonb where id = b;
  assert t.fails(format('update public.profiles set weather_window = ''[]''::jsonb where id = %L', a)), 'non-object weather_window accepted';
  perform t.logout();
  assert (select weather_window->>'city' from public.profiles where id = a) = 'Karachi', 'own weather_window not saved';
  assert (select coalesce(weather_window->>'city', '') from public.profiles where id = b) <> 'Hijack', 'A modified B weather_window';

  -- 22. Phase 5 (0009): Reach Out, notifications & realtime
  -- 22a. Extended feeling types ('miss-you', 'kiss', 'call-me') accepted and mirrored; unknown rejected
  perform t.login('A');
  insert into public.feelings(to_id, type) values (b, 'miss-you'), (b, 'kiss'), (b, 'call-me');
  assert t.fails(format('insert into public.feelings(to_id, type) values (%L, ''wave'')', b)), 'unknown feeling type accepted';
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'feeling' and actor_id = a and payload->>'type' in ('miss-you', 'kiss', 'call-me')) = 3,
    'extended feeling types must mirror into events_feed';

  -- 22b. Promises: give, redeem, immutable after redeem, expiry enforced, delete unredeemed own, 3/day star cap
  select count(*) into stars_before from public.star_ledger where user_id = a and reason = 'promise_given';
  perform t.login('A');
  assert t.fails(format('insert into public.promises(to_id, title) values (%L, ''   '')', b)), 'blank promise title accepted';
  assert t.fails(format('insert into public.promises(to_id, title) values (%L, repeat(''x'', 81))', b)), 'long promise title accepted';
  insert into public.promises(to_id, title, description, redeemed_at) values (b, 'One free hug', 'Anytime', now()) returning id into p_id;
  assert (select redeemed_at is null from public.promises where id = p_id), 'new promise must start unredeemed';
  insert into public.promises(to_id, title, expires_at) values (b, 'Expiring coupon', now() + interval '1 hour') returning id into p_exp;
  insert into public.promises(to_id, title) values (b, 'Removable coupon') returning id into p_del;
  insert into public.promises(to_id, title) values (b, 'Fourth coupon today');
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'promise_given' and actor_id = a and payload->>'title' = 'One free hug') = 1, 'promise_given event missing';
  assert (select count(*) from public.star_ledger where user_id = a and reason = 'promise_given') - stars_before = 3, 'promise_given stars must cap at 3 per local day';

  perform t.login('B');
  update public.promises set redeemed_at = now() where id = p_id;
  assert t.fails(format('update public.promises set redeemed_at = null where id = %L', p_id)), 'redeemed promise was un-redeemed';
  perform t.logout();
  assert (select redeemed_at is not null from public.promises where id = p_id), 'promise redemption failed';
  assert (select count(*) from public.events_feed where type = 'promise_redeemed' and actor_id = b and payload->>'title' = 'One free hug') = 1, 'promise_redeemed event missing';

  -- A cannot delete redeemed promise, but can delete own unredeemed promise
  perform t.login('A');
  delete from public.promises where id = p_id;
  delete from public.promises where id = p_del;
  perform t.logout();
  assert (select count(*) from public.promises where id = p_id) = 1, 'A deleted a redeemed promise';
  assert (select count(*) from public.promises where id = p_del) = 0, 'A could not delete own unredeemed promise';

  -- Expired promise cannot be redeemed
  update public.promises set expires_at = now() - interval '1 minute' where id = p_exp;
  perform t.login('B');
  assert t.fails(format('update public.promises set redeemed_at = now() where id = %L', p_exp)), 'expired promise was redeemed';
  perform t.logout();

  -- 22c. Letters: stationery, delivery guard, sealed storage photo, open finality, no body in feed, 2/day star cap
  select count(*) into stars_before from public.star_ledger where user_id = a and reason = 'letter_sent';
  perform t.login('A');
  assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'letters/' || b || '/hijack.webp', a)), 'A uploaded letter photo to B folder';
  insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'letters/' || a || '/sealed.webp', a);
  assert t.fails(format('insert into public.letters(to_id, body, stationery, deliver_at) values (%L, ''hi'', ''neon'', now() + interval ''1 hour'')', b)), 'invalid stationery accepted';
  assert t.fails(format('insert into public.letters(to_id, body, deliver_at) values (%L, ''hi'', now() - interval ''1 hour'')', b)), 'backdated letter accepted';
  assert t.fails(format('insert into public.letters(to_id, body, photo_path, deliver_at) values (%L, ''hi'', %L, now() + interval ''1 hour'')', b, 'letters/' || b || '/x.webp')), 'other folder letter photo accepted';
  insert into public.letters(to_id, body, stationery, photo_path, deliver_at, opened_at)
    values (b, 'Sealed letter secret text', 'lavender', 'letters/' || a || '/sealed.webp', now() + interval '1 hour', now())
    returning id into l_id;
  insert into public.letters(to_id, body, deliver_at) values (b, 'Second letter today', now() + interval '2 hours');
  insert into public.letters(to_id, body, deliver_at) values (b, 'Third letter today', now() + interval '3 hours');
  perform t.logout();
  assert (select opened_at is null from public.letters where id = l_id), 'new letter must start unopened';
  assert (select count(*) from public.events_feed where payload::text like '%Sealed letter secret text%') = 0, 'sealed letter body leaked to events_feed';
  assert (select count(*) from public.star_ledger where user_id = a and reason = 'letter_sent') = 2,
    'letter_sent stars must cap at 2 per local day (including earlier letter in section 5)';

  perform t.login('B');
  assert t.n(format('select count(*) from public.letters where id = %L', l_id)) = 0, 'B read sealed letter early';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'letters/' || a || '/sealed.webp')) = 0, 'B opened sealed letter photo early';
  perform t.logout();

  update public.letters set deliver_at = now() - interval '1 minute' where id = l_id;
  perform t.login('B');
  assert t.n(format('select count(*) from public.letters where id = %L', l_id)) = 1, 'B could not read delivered letter';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'letters/' || a || '/sealed.webp')) = 1, 'B could not open delivered letter photo';
  update public.letters set opened_at = now() where id = l_id;
  assert t.fails(format('update public.letters set opened_at = null where id = %L', l_id)), 'opened letter was re-sealed';
  perform t.logout();

  -- 22d. Voice notes: duration 1..60, own folder, favorite toggle without editing caption/path, delete own, 3/day cap
  select count(*) into stars_before from public.star_ledger where user_id = a and reason = 'voice_note';
  perform t.login('A');
  assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''voice'', %L, %L)', b || '/hijack.webm', a)), 'A uploaded voice note to B folder';
  insert into storage.objects(bucket_id, name, owner_id) values ('voice', a || '/clip1.webm', a);
  assert t.fails(format('insert into public.voice_notes(to_id, storage_path, duration_s) values (%L, %L, 0)', b, a || '/clip1.webm')), '0s voice note accepted';
  assert t.fails(format('insert into public.voice_notes(to_id, storage_path, duration_s) values (%L, %L, 61)', b, a || '/clip1.webm')), '61s voice note accepted';
  assert t.fails(format('insert into public.voice_notes(to_id, storage_path, duration_s) values (%L, %L, 12)', b, b || '/clip1.webm')), 'other folder voice note accepted';
  insert into public.voice_notes(to_id, storage_path, duration_s, caption) values (b, a || '/clip1.webm', 15, 'Good morning') returning id into v_id;
  insert into public.voice_notes(to_id, storage_path, duration_s) values (b, a || '/clip2.webm', 10);
  insert into public.voice_notes(to_id, storage_path, duration_s) values (b, a || '/clip3.webm', 20);
  insert into public.voice_notes(to_id, storage_path, duration_s) values (b, a || '/clip4.webm', 25);
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'voice_note' and actor_id = a) >= 1, 'voice_note event missing';
  assert (select count(*) from public.star_ledger where user_id = a and reason = 'voice_note') - stars_before = 3, 'voice_note stars must cap at 3 per local day';

  perform t.login('B');
  update public.voice_notes set favorited = true where id = v_id;
  assert t.fails(format('update public.voice_notes set caption = ''hacked'' where id = %L', v_id)), 'B edited voice note caption';
  assert t.fails(format('update public.voice_notes set storage_path = ''hacked'' where id = %L', v_id)), 'B edited voice note storage_path';
  perform t.logout();
  assert (select favorited and caption = 'Good morning' from public.voice_notes where id = v_id), 'voice note favorite toggle failed';

  perform t.login('A');
  assert t.fails(format('delete from public.voice_notes where id = %L', v_id)), 'A must not delete voice note B favorited (S-27)';
  perform t.logout();

  perform t.login('B');
  update public.voice_notes set favorited = false where id = v_id;
  perform t.logout();

  perform t.login('A');
  delete from public.voice_notes where id = v_id;
  delete from storage.objects where bucket_id = 'voice' and name = a || '/clip1.webm';
  perform t.logout();
  assert (select count(*) from public.voice_notes where id = v_id) = 0, 'A could not delete own unfavorited voice note';

  -- 22e. profiles.notification_prefs: own profile only, object JSONB only
  perform t.login('A');
  update public.profiles set notification_prefs = '{"enabled": true, "feelings": true}'::jsonb where id = a;
  update public.profiles set notification_prefs = '{"enabled": false}'::jsonb where id = b;
  assert t.fails(format('update public.profiles set notification_prefs = ''[]''::jsonb where id = %L', a)), 'non-object notification_prefs accepted';
  perform t.logout();
  assert (select (notification_prefs->>'enabled')::boolean from public.profiles where id = a) = true, 'own notification_prefs not saved';
  assert (select coalesce(notification_prefs->>'enabled', '') from public.profiles where id = b) <> 'false', 'A modified B notification_prefs';

  -- 22f. Internal Phase 5 trigger functions blocked for authenticated and anon
  perform t.login('A');
  assert t.fails('select public.promises_guard()'), 'authenticated called promises_guard';
  assert t.fails('select public.promises_events_trg()'), 'authenticated called promises_events_trg';
  assert t.fails('select public.letters_guard()'), 'authenticated called letters_guard';
  assert t.fails('select public.letters_events_trg()'), 'authenticated called letters_events_trg';
  assert t.fails('select public.voice_notes_guard()'), 'authenticated called voice_notes_guard';
  assert t.fails('select public.voice_notes_events_trg()'), 'authenticated called voice_notes_events_trg';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails('select public.promises_guard()'), 'anon called promises_guard';
  assert t.fails('select public.letters_guard()'), 'anon called letters_guard';
  assert t.fails('select public.voice_notes_guard()'), 'anon called voice_notes_guard';
  perform t.logout();

  -- 23. Migration 0011: deleting or resetting source rows cleans up events_feed automatically
  perform t.login('A');
  insert into public.promises(to_id, title) values (b, 'Cleanup test promise') returning id into p_id;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'promise_given' and payload->>'promise_id' = p_id::text) = 1,
    'promise_given must record promise_id';
  perform t.login('A');
  delete from public.promises where id = p_id;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'promise_given' and payload->>'promise_id' = p_id::text) = 0,
    'deleting a promise must remove its events_feed row';

  perform t.login('A');
  insert into public.voice_notes(to_id, storage_path, duration_s) values (b, a || '/cleanup.webm', 8) returning id into v_id;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'voice_note' and payload->>'voice_note_id' = v_id::text) = 1,
    'voice_note must record voice_note_id';
  perform t.login('A');
  delete from public.voice_notes where id = v_id;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'voice_note' and payload->>'voice_note_id' = v_id::text) = 0,
    'deleting a voice note must remove its events_feed row';

  update public.pet_state set last_fed_at = now() where id is not null;
  insert into public.events_feed(type, actor_id, payload) values ('pet_fed', a, '{"source":"snack"}'::jsonb);
  update public.pet_state set last_fed_at = null where id is not null;
  assert (select count(*) from public.events_feed where type = 'pet_fed') = 0,
    'resetting pet_state.last_fed_at to null must remove pet_fed events';

  delete from public.room_unlocks where item_key = 'cozy_rug';
  assert (select count(*) from public.events_feed where type = 'room_unlock' and payload->>'item_key' = 'cozy_rug') = 0,
    'deleting a room_unlock must remove its events_feed row';

  -- 24. Migration 0010 & 0012: realtime replica identity + mint/pet letter stationery
  assert (select relreplident from pg_class where oid = 'public.notes'::regclass) = 'f',
    'notes must have REPLICA IDENTITY FULL for delete realtime events';
  perform t.login('A');
  insert into public.letters(to_id, body, stationery, deliver_at) values (b, 'Mint note', 'mint', now() + interval '1 hour');
  insert into public.letters(to_id, body, stationery, deliver_at, open_together) values (b, 'Pet note', 'pet', now() + interval '1 hour', true) returning id into l_id;
  perform t.logout();
  assert (select open_together from public.letters where id = l_id) = true, 'open_together flag not saved';

  -- 25. Migration 0013: claim_first_login is a no-op once claimed
  select first_login_at into first_login_before from public.profiles where id = a;
  perform t.login('A');
  perform public.claim_first_login('Asia/Karachi');
  perform t.logout();
  assert (select first_login_at from public.profiles where id = a) = first_login_before,
    'claim_first_login must preserve first_login_at on repeat calls';

  -- 26. Migration 0014 & 0015: get_corner_snapshot RLS, push_subscriptions owner-only, voice_notes played RPC
  perform t.login('C');
  assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)), 'stranger called get_corner_snapshot';
  perform t.logout();

  perform t.login('B');
  snap_json := public.get_corner_snapshot(d0);
  assert (snap_json ? 'moods') and (snap_json ? 'totalFeelingsCount'), 'snapshot missing expected keys';
  assert (select count(*) from jsonb_array_elements(snap_json->'letters') e where e->>'id' = l_id::text) = 0,
    'get_corner_snapshot leaked sealed letter';
  perform t.logout();

  -- Letters open_together and notified_at are immutable to authenticated users
  update public.letters set deliver_at = now() - interval '1 minute' where id = l_id;
  perform t.login('B');
  assert t.fails(format('update public.letters set open_together = false where id = %L', l_id)),
    'authenticated must not be able to update open_together';
  assert t.fails(format('update public.letters set notified_at = now() where id = %L', l_id)),
    'authenticated must not be able to update notified_at';
  update public.letters set opened_at = now() where id = l_id;
  perform t.logout();
  assert (select open_together = true and notified_at is null and opened_at is not null from public.letters where id = l_id),
    'authenticated modified open_together or notified_at';

  -- Owner-only push_subscriptions: B cannot see or delete A subscriptions, invalid hosts rejected
  perform t.login('A');
  assert t.fails('insert into public.push_subscriptions(endpoint, p256dh, auth_key) values (''https://evil.example/sub'', ''k1'', ''k2'')'),
    'disallowed push endpoint host accepted';
  insert into public.push_subscriptions(endpoint, p256dh, auth_key)
    values ('https://fcm.googleapis.com/fcm/send/test-device-a', 'p256dh_val', 'auth_val');
  assert t.n('select count(*) from public.push_subscriptions') = 1, 'A could not read own push subscription';
  assert t.fails(format('update public.profiles set push_subscriptions = ''[]''::jsonb where id = %L', a)),
    'legacy profiles.push_subscriptions must not be writable by authenticated';
  perform t.logout();

  perform t.login('B');
  assert t.n('select count(*) from public.push_subscriptions') = 0, 'B saw A push subscription';
  delete from public.push_subscriptions;
  perform t.logout();
  assert (select count(*) from public.push_subscriptions where user_id = a) = 1, 'B deleted A push subscription';

  -- Voice notes: listened_at & play_count protected, incremented via mark_voice_note_played() for receiver only
  perform t.login('A');
  insert into public.voice_notes(to_id, storage_path, duration_s)
    values (b, a || '/playcheck.webm', 12) returning id into v_id;
  assert t.fails(format('select public.mark_voice_note_played(%L)', v_id)), 'sender marked own voice note played';
  perform t.logout();

  perform t.login('B');
  assert t.fails(format('update public.voice_notes set play_count = 999 where id = %L', v_id)),
    'authenticated must not be able to update voice_notes.play_count';
  assert t.fails(format('update public.voice_notes set listened_at = now() where id = %L', v_id)),
    'authenticated must not be able to update voice_notes.listened_at';
  perform t.logout();
  assert (select play_count = 0 and listened_at is null from public.voice_notes where id = v_id),
    'direct update tampered with play_count or listened_at';

  perform t.login('B');
  play_json := public.mark_voice_note_played(v_id);
  assert (play_json->>'play_count')::int = 1 and (play_json->>'listened_at') is not null,
    'mark_voice_note_played failed to record play';
  assert coalesce(current_setting('olc.voice_play', true), '0') = '0', 'olc.voice_play flag leaked';
  perform t.logout();

  -- 27. Mode B privilege hygiene for 0015 functions
  perform t.login('A');
  assert t.fails('select public.push_subscriptions_guard()'), 'authenticated called push_subscriptions_guard';
  perform t.logout();
  perform set_config('role', 'anon', true);
  assert t.fails('select public.push_subscriptions_guard()'), 'anon called push_subscriptions_guard';
  assert t.fails(format('select public.mark_voice_note_played(%L)', v_id)), 'anon called mark_voice_note_played';
  assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)), 'anon called get_corner_snapshot';
  perform t.logout();

  -- 28. Migration 0016: flower feeling type & item in events_feed payload
  perform t.login('A');
  insert into public.feelings (to_id, type, item) values (b, 'flower', 'rose');
  perform t.logout();
  assert exists (
    select 1 from public.events_feed
     where type = 'feeling'
       and payload->>'type' = 'flower'
       and payload->>'item' = 'rose'
  ), 'flower feeling did not emit events_feed payload with item';

  -- 29. Phase 6 (0017 / Section 24a-24d): Capsules, Timeline Events, Photo Corkboard & On This Day
  -- 24a. Capsules: content/title/date checks, storage sealing (photo + voice), open finality, delete before unlock, cleanup, 2/day cap
  perform t.login('A');
  assert t.fails('insert into public.capsules("to", unlock_at) values (''b'', now() + interval ''1 hour'')'),
    'empty capsule accepted';
  assert t.fails('insert into public.capsules("to", body, unlock_at) values (''b'', ''   '', now() + interval ''1 hour'')'),
    'whitespace-only capsule accepted';
  assert t.fails('insert into public.capsules("to", title, body, unlock_at) values (''b'', repeat(''x'', 81), ''hi'', now() + interval ''1 hour'')'),
    'overlong capsule title accepted';
  assert t.fails('insert into public.capsules("to", title, body, unlock_at) values (''b'', ''   '', ''hi'', now() + interval ''1 hour'')'),
    'blank capsule title accepted';
  assert t.fails('insert into public.capsules("to", body, unlock_at) values (''b'', ''backdated'', now() - interval ''1 hour'')'),
    'past non-self capsule accepted';
  assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'capsules/' || b || '/hijack.webp', a)),
    'A uploaded capsule photo to B folder';
  assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''voice'', %L, %L)', 'capsules/' || b || '/hijack.webm', a)),
    'A uploaded capsule voice to B folder';
  insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'capsules/' || a || '/secret.webp', a);
  insert into storage.objects(bucket_id, name, owner_id) values ('voice', 'capsules/' || a || '/secret.webm', a);
  assert t.fails(format('insert into public.capsules("to", photo_path, unlock_at) values (''b'', %L, now() + interval ''1 hour'')', 'capsules/' || b || '/x.webp')),
    'other folder capsule photo_path accepted';
  assert t.fails(format('insert into public.capsules("to", voice_path, unlock_at) values (''b'', %L, now() + interval ''1 hour'')', 'capsules/' || b || '/x.webm')),
    'other folder capsule voice_path accepted';

  insert into public.capsules("to", title, body, photo_path, voice_path, unlock_at, opened_at)
    values ('b', 'Future surprise', 'Super secret capsule text', 'capsules/' || a || '/secret.webp', 'capsules/' || a || '/secret.webm', now() + interval '2 hours', now())
    returning id into cap_id;
  insert into public.capsules("to", body, unlock_at)
    values ('both', 'Removable sealed capsule', now() + interval '2 hours')
    returning id into cap_del;
  insert into public.capsules("to", title, body, unlock_at)
    values ('self', 'Note to self', 'Private future me note', now() - interval '1 minute')
    returning id into cap_self;
  assert t.fails(format('update public.capsules set opened_at = now() where id = %L', cap_id)),
    'author opened sealed capsule before unlock_at';
  perform t.logout();

  assert (select opened_at is null from public.capsules where id = cap_id), 'new capsule must start unopened';
  assert (select count(*) from public.events_feed where payload::text like '%Super secret capsule text%' or payload::text like '%Future surprise%') = 0,
    'sealed capsule content leaked to events_feed';

  perform t.login('B');
  assert t.n(format('select count(*) from public.capsules where id = %L', cap_id)) = 0, 'B read sealed capsule early';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'capsules/' || a || '/secret.webp')) = 0,
    'B opened sealed capsule photo early';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''voice'' and name = %L', 'capsules/' || a || '/secret.webm')) = 0,
    'B opened sealed capsule voice note early';
  perform t.logout();

  -- A can delete own sealed capsule before unlock
  perform t.login('A');
  delete from public.capsules where id = cap_del;
  perform t.logout();
  assert (select count(*) from public.capsules where id = cap_del) = 0, 'A could not delete own sealed capsule before unlock';

  -- Unlock cap_id -> B can read row, photo, and voice, open it once, and cannot clear opened_at
  update public.capsules set unlock_at = now() - interval '1 minute' where id = cap_id;
  perform t.login('B');
  assert t.n(format('select count(*) from public.capsules where id = %L', cap_id)) = 1, 'B could not read unlocked capsule';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'capsules/' || a || '/secret.webp')) = 1,
    'B could not open unlocked capsule photo';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''voice'' and name = %L', 'capsules/' || a || '/secret.webm')) = 1,
    'B could not open unlocked capsule voice note';
  update public.capsules set opened_at = now() where id = cap_id;
  assert t.fails(format('update public.capsules set opened_at = null where id = %L', cap_id)),
    'opened capsule was re-sealed';
  update public.capsules set opened_at = now() + interval '5 minutes' where id = cap_id;
  perform t.logout();

  assert (select opened_at is not null from public.capsules where id = cap_id), 'capsule open failed';
  assert (select count(*) from public.events_feed where type = 'capsule_unlocked' and payload->>'capsule_id' = cap_id::text) = 1,
    'capsule_unlocked event must emit exactly once on first open';

  -- A cannot delete own capsule after unlock; opening a self capsule emits no feed event
  perform t.login('A');
  delete from public.capsules where id = cap_id;
  update public.capsules set opened_at = now() where id = cap_self;
  perform t.logout();
  assert (select count(*) from public.capsules where id = cap_id) = 1, 'A deleted own capsule after unlock';
  assert (select count(*) from public.events_feed where type = 'capsule_unlocked' and payload->>'capsule_id' = cap_self::text) = 0,
    'self capsule must not emit capsule_unlocked event';

  -- Deleting a capsule cleans up its capsule_unlocked event
  perform t.login('B');
  insert into public.capsules("to", title, body, unlock_at) values ('a', 'Cleanup cap', 'hello', now() + interval '1 hour') returning id into cap_del;
  insert into public.capsules("to", body, unlock_at) values ('a', 'B cap 2', now() + interval '2 hours');
  insert into public.capsules("to", body, unlock_at) values ('a', 'B cap 3', now() + interval '3 hours');
  perform t.logout();
  assert (select count(*) from public.star_ledger where user_id = b and reason = 'capsule_sealed') = 2,
    'capsule_sealed stars must cap at 2 per local day';
  update public.capsules set unlock_at = now() - interval '1 minute' where id = cap_del;
  perform t.login('A');
  update public.capsules set opened_at = now() where id = cap_del;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'capsule_unlocked' and payload->>'capsule_id' = cap_del::text) = 1,
    'expected capsule_unlocked before delete cleanup';
  delete from public.capsules where id = cap_del;
  assert (select count(*) from public.events_feed where type = 'capsule_unlocked' and payload->>'capsule_id' = cap_del::text) = 0,
    'deleting a capsule must clean up its capsule_unlocked event';

  -- 24b. Timeline events: checks, own-folder photo, soft-delete privacy + Undo, events cleanup, 3/day cap
  perform t.login('A');
  assert t.fails('insert into public.timeline_events(title, event_date) values (''   '', ''2025-05-01'')'), 'blank timeline title accepted';
  assert t.fails('insert into public.timeline_events(title, event_date) values (repeat(''x'', 81), ''2025-05-01'')'), 'overlong timeline title accepted';
  assert t.fails('insert into public.timeline_events(title, event_date, emoji) values (''Trip'', ''2025-05-01'', repeat(''a'', 17))'), 'overlong timeline emoji accepted';
  assert t.fails('insert into public.timeline_events(title, event_date, description) values (''Trip'', ''2025-05-01'', repeat(''a'', 1001))'), 'overlong timeline description accepted';
  assert t.fails('insert into public.timeline_events(title, event_date) values (''Old'', ''1899-12-31'')'), 'pre-1900 timeline date accepted';
  assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'timeline/' || b || '/hijack.webp', a)),
    'A uploaded timeline photo to B folder';
  insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'timeline/' || a || '/trip.webp', a);
  assert t.fails(format('insert into public.timeline_events(title, event_date, photo_path) values (''Trip'', ''2025-05-01'', %L)', 'timeline/' || b || '/x.webp')),
    'other folder timeline photo_path accepted';
  insert into public.timeline_events(title, event_date, emoji, description, photo_path)
    values ('First trip', '2025-05-01', '✈️', 'Sunny weekend', 'timeline/' || a || '/trip.webp')
    returning id into tl_id;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'timeline_event' and payload->>'timeline_id' = tl_id::text) = 1,
    'timeline_event missing from events_feed';

  perform t.login('B');
  assert t.n(format('select count(*) from public.timeline_events where id = %L', tl_id)) = 1, 'B could not read active timeline event';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'timeline/' || a || '/trip.webp')) = 1,
    'B could not open active timeline photo';
  assert t.fails(format('update public.timeline_events set description = ''Sunny weekend together'' where id = %L', tl_id)),
    'B edited A timeline milestone';
  assert t.fails(format('update public.timeline_events set deleted_at = now() where id = %L', tl_id)),
    'B soft-deleted A timeline milestone';
  delete from public.timeline_events where id = tl_id;
  perform t.logout();
  assert (select count(*) from public.timeline_events where id = tl_id) = 1, 'B hard-deleted A timeline milestone';

  perform t.login('A');
  update public.timeline_events set deleted_at = now() where id = tl_id;
  assert t.n(format('select count(*) from public.timeline_events where id = %L', tl_id)) = 1, 'A lost Undo access to soft-deleted milestone';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'timeline/' || a || '/trip.webp')) = 1,
    'A lost Undo access to soft-deleted timeline photo';
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'timeline_event' and payload->>'timeline_id' = tl_id::text) = 0,
    'soft-deleting timeline event must remove its events_feed row';

  perform t.login('B');
  assert t.n(format('select count(*) from public.timeline_events where id = %L', tl_id)) = 0, 'B saw soft-deleted timeline milestone';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'timeline/' || a || '/trip.webp')) = 0,
    'B opened soft-deleted timeline photo';
  perform t.logout();

  perform t.login('A');
  update public.timeline_events set deleted_at = null where id = tl_id;
  perform t.logout();
  perform t.login('B');
  assert t.n(format('select count(*) from public.timeline_events where id = %L', tl_id)) = 1, 'B did not see restored timeline milestone';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'timeline/' || a || '/trip.webp')) = 1,
    'B did not see restored timeline photo';
  perform t.logout();

  perform t.login('A');
  delete from public.timeline_events where id = tl_id;
  perform t.logout();
  assert (select count(*) from public.timeline_events where id = tl_id) = 0, 'A could not hard-delete own timeline milestone';

  perform t.login('B');
  insert into public.timeline_events(title, event_date) values ('M1', '2025-01-01');
  insert into public.timeline_events(title, event_date) values ('M2', '2025-02-01');
  insert into public.timeline_events(title, event_date) values ('M3', '2025-03-01');
  insert into public.timeline_events(title, event_date) values ('M4', '2025-04-01');
  perform t.logout();
  assert (select count(*) from public.star_ledger where user_id = b and reason = 'timeline_event') = 3,
    'timeline_event stars must cap at 3 per local day';

  -- 24c. Photo Corkboard: bounds checks, own-folder photo, collaborative arrange without hijacking path/owner/delete, soft-delete privacy, 5/day cap
  perform t.login('A');
  assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'corkboard/' || b || '/hijack.webp', a)),
    'A uploaded corkboard photo to B folder';
  insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'corkboard/' || a || '/pin1.webp', a);
  assert t.fails(format('insert into public.corkboard_items(photo_path) values (%L)', 'corkboard/' || b || '/x.webp')),
    'other folder corkboard photo_path accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, caption) values (%L, repeat(''x'', 141))', 'corkboard/' || a || '/pin1.webp')),
    'overlong corkboard caption accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, x) values (%L, -1)', 'corkboard/' || a || '/pin1.webp')), 'x < 0 accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, x) values (%L, 101)', 'corkboard/' || a || '/pin1.webp')), 'x > 100 accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, y) values (%L, 101)', 'corkboard/' || a || '/pin1.webp')), 'y > 100 accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, rotation) values (%L, 46)', 'corkboard/' || a || '/pin1.webp')), 'rotation > 45 accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, z) values (%L, 1001)', 'corkboard/' || a || '/pin1.webp')), 'z > 1000 accepted';
  assert t.fails(format('insert into public.corkboard_items(photo_path, stickers) values (%L, ''{}''::jsonb)', 'corkboard/' || a || '/pin1.webp')), 'non-array stickers accepted';

  insert into public.corkboard_items(photo_path, caption, x, y, rotation, z, stickers)
    values ('corkboard/' || a || '/pin1.webp', 'Coffee walk', 20, 30, -5, 1, '["sparkle"]'::jsonb)
    returning id into cb_id;
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'corkboard_pin' and payload->>'corkboard_id' = cb_id::text) = 1,
    'corkboard_pin missing from events_feed';

  perform t.login('B');
  update public.corkboard_items
     set x = 55, y = 45, rotation = 8, z = 4, stickers = '["sparkle","heart"]'::jsonb,
         photo_path = 'corkboard/' || b || '/hijack.webp', created_by = b
   where id = cb_id;
  assert t.fails(format('update public.corkboard_items set caption = ''Hijacked caption'' where id = %L', cb_id)),
    'B edited A corkboard caption';
  assert t.fails(format('update public.corkboard_items set deleted_at = now() where id = %L', cb_id)),
    'B soft-deleted A corkboard pin';
  delete from public.corkboard_items where id = cb_id;
  perform t.logout();
  assert (select x = 55 and y = 45 and rotation = 8 and z = 4 and created_by = a and photo_path = 'corkboard/' || a || '/pin1.webp' from public.corkboard_items where id = cb_id),
    'B collaborative corkboard update failed or tampered with owner/photo_path';

  perform t.login('A');
  update public.corkboard_items set deleted_at = now() where id = cb_id;
  assert t.n(format('select count(*) from public.corkboard_items where id = %L', cb_id)) = 1, 'A lost Undo access to soft-deleted pin';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'corkboard/' || a || '/pin1.webp')) = 1,
    'A lost Undo access to soft-deleted corkboard photo';
  perform t.logout();
  assert (select count(*) from public.events_feed where type = 'corkboard_pin' and payload->>'corkboard_id' = cb_id::text) = 0,
    'soft-deleting corkboard pin must remove its events_feed row';

  perform t.login('B');
  assert t.n(format('select count(*) from public.corkboard_items where id = %L', cb_id)) = 0, 'B saw soft-deleted corkboard pin';
  assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'corkboard/' || a || '/pin1.webp')) = 0,
    'B opened soft-deleted corkboard photo';
  perform t.logout();

  perform t.login('B');
  for expected in 1..6 loop
    insert into public.corkboard_items(photo_path, x, y)
      values ('corkboard/' || b || '/p' || expected || '.webp', expected * 10, expected * 10);
  end loop;
  perform t.logout();
  assert (select count(*) from public.star_ledger where user_id = b and reason = 'corkboard_pin') = 5,
    'corkboard_pin stars must cap at 5 per local day';

  -- 24d. get_corner_snapshot (onThisDayCount + capsule title/to), Realtime replica identity & internal triggers
  perform t.login('A');
  insert into public.timeline_events(title, event_date)
    values ('Four years ago today', (d0 - interval '4 years')::date);
  perform t.logout();

  perform t.login('B');
  snap_json := public.get_corner_snapshot(d0);
  assert (snap_json ? 'onThisDayCount') and (snap_json->>'onThisDayCount')::int >= 1,
    'get_corner_snapshot missing or zero onThisDayCount';
  assert exists (
    select 1 from jsonb_array_elements(snap_json->'capsules') e
     where e->>'id' = cap_id::text
       and e->>'title' = 'Future surprise'
       and e->>'to' = 'b'
  ), 'get_corner_snapshot capsules missing title or to';
  perform t.logout();

  perform t.login('C');
  assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)), 'stranger called updated get_corner_snapshot';
  perform t.logout();

  assert (select relreplident from pg_class where oid = 'public.capsules'::regclass) = 'f', 'capsules missing REPLICA IDENTITY FULL';
  assert (select relreplident from pg_class where oid = 'public.timeline_events'::regclass) = 'f', 'timeline_events missing REPLICA IDENTITY FULL';
  assert (select relreplident from pg_class where oid = 'public.corkboard_items'::regclass) = 'f', 'corkboard_items missing REPLICA IDENTITY FULL';

  perform t.login('A');
  assert t.fails('select public.capsules_guard()'), 'authenticated called capsules_guard';
  assert t.fails('select public.capsules_events_trg()'), 'authenticated called capsules_events_trg';
  assert t.fails('select public.capsules_cleanup_events_trg()'), 'authenticated called capsules_cleanup_events_trg';
  assert t.fails('select public.timeline_events_guard()'), 'authenticated called timeline_events_guard';
  assert t.fails('select public.timeline_events_events_trg()'), 'authenticated called timeline_events_events_trg';
  assert t.fails('select public.timeline_events_cleanup_events_trg()'), 'authenticated called timeline_events_cleanup_events_trg';
  assert t.fails('select public.corkboard_items_guard()'), 'authenticated called corkboard_items_guard';
  assert t.fails('select public.corkboard_items_events_trg()'), 'authenticated called corkboard_items_events_trg';
  assert t.fails('select public.corkboard_items_cleanup_events_trg()'), 'authenticated called corkboard_items_cleanup_events_trg';
  perform t.logout();

  perform set_config('role', 'anon', true);
  assert t.fails('select public.capsules_guard()'), 'anon called capsules_guard';
  assert t.fails('select public.capsules_events_trg()'), 'anon called capsules_events_trg';
  assert t.fails('select public.capsules_cleanup_events_trg()'), 'anon called capsules_cleanup_events_trg';
  assert t.fails('select public.timeline_events_guard()'), 'anon called timeline_events_guard';
  assert t.fails('select public.timeline_events_events_trg()'), 'anon called timeline_events_events_trg';
  assert t.fails('select public.timeline_events_cleanup_events_trg()'), 'anon called timeline_events_cleanup_events_trg';
  assert t.fails('select public.corkboard_items_guard()'), 'anon called corkboard_items_guard';
  assert t.fails('select public.corkboard_items_events_trg()'), 'anon called corkboard_items_events_trg';
  assert t.fails('select public.corkboard_items_cleanup_events_trg()'), 'anon called corkboard_items_cleanup_events_trg';
  assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)), 'anon called updated get_corner_snapshot';
  perform t.logout();

  -- 30. Migration 0018: 30-minute edit & delete window on sealed capsules
  perform t.login('A');
  insert into public.capsules("to", title, body, photo_path, voice_path, unlock_at)
    values ('b', 'Initial cap', 'First draft', 'capsules/' || a || '/edit-pic.webp', 'capsules/' || a || '/edit-voice.webm', now() + interval '2 days')
    returning id into cap_del;
  update public.capsules
     set title = 'Edited cap',
         body = 'Updated words',
         photo_path = null,
         voice_path = null,
         unlock_at = now() + interval '3 days'
   where id = cap_del;
  perform t.logout();
  assert (select title = 'Edited cap' and body = 'Updated words' and photo_path is null and voice_path is null from public.capsules where id = cap_del),
    'author must be able to edit sealed capsule and clear attachments within 30 minutes';

  -- B cannot edit A sealed capsule
  perform t.login('B');
  update public.capsules set title = 'Hijack' where id = cap_del;
  perform t.logout();
  assert (select title = 'Edited cap' from public.capsules where id = cap_del),
    'non-author must not edit another person sealed capsule';

  -- After 30 minutes, author can neither edit nor delete the sealed capsule
  update public.capsules set created_at = now() - interval '31 minutes' where id = cap_del;
  perform t.login('A');
  assert t.fails(format('update public.capsules set body = ''Too late'' where id = %L', cap_del)),
    'author must not edit sealed capsule after 30 minutes';
  delete from public.capsules where id = cap_del;
  perform t.logout();
  assert (select count(*) from public.capsules where id = cap_del) = 1,
    'author must not delete sealed capsule after 30 minutes';

  -- 31. Migration 0019: Timeline 24h edit / 48h delete windows, corkboard max 2 stickers, on_this_day_notified_day protection
  perform t.login('A');
  insert into public.timeline_events(title, event_date) values ('Window test', d0) returning id into tl_id;
  update public.timeline_events set title = 'Window test edited' where id = tl_id;
  perform t.logout();
  assert (select title = 'Window test edited' from public.timeline_events where id = tl_id),
    'timeline event must be editable within 24 hours';

  -- At 25 hours: edit still allowed (S-30 30-day window), delete still allowed (within 48h)
  update public.timeline_events set created_at = now() - interval '25 hours' where id = tl_id;
  perform t.login('A');
  update public.timeline_events set title = 'Window test edited 25h' where id = tl_id;
  perform t.logout();
  assert (select title = 'Window test edited 25h' from public.timeline_events where id = tl_id),
    'timeline event must be editable at 25 hours (30-day window, S-30)';

  -- At 31 days: edit rejected
  update public.timeline_events set created_at = now() - interval '31 days' where id = tl_id;
  perform t.login('A');
  assert t.fails(format('update public.timeline_events set title = ''Too late'' where id = %L', tl_id)),
    'timeline event must not be editable after 30 days';
  perform t.logout();

  -- Restore to 25 hours so delete window test (48h) still passes
  update public.timeline_events set created_at = now() - interval '25 hours' where id = tl_id;
  perform t.login('A');
  update public.timeline_events set deleted_at = now() where id = tl_id;
  update public.timeline_events set deleted_at = null where id = tl_id;
  perform t.logout();

  -- At 49 hours: soft-delete and hard-delete both rejected
  update public.timeline_events set created_at = now() - interval '49 hours' where id = tl_id;
  perform t.login('A');
  assert t.fails(format('update public.timeline_events set deleted_at = now() where id = %L', tl_id)),
    'timeline event must not be soft-deletable after 48 hours';
  assert t.fails(format('delete from public.timeline_events where id = %L', tl_id)),
    'timeline event must not be hard-deletable after 48 hours';
  perform t.logout();

  -- Corkboard max 2 stickers enforced
  perform t.login('A');
  insert into public.corkboard_items(photo_path, stickers)
    values ('corkboard/' || a || '/max2.webp', '["heart","sparkle"]'::jsonb)
    returning id into cb_id;
  assert t.fails(format('update public.corkboard_items set stickers = ''["heart","sparkle","star"]''::jsonb where id = %L', cb_id)),
    'corkboard item with 3 stickers must be rejected';
  assert t.fails(format('update public.profiles set on_this_day_notified_day = %L::date where id = %L', d0, a)),
    'authenticated must not update on_this_day_notified_day';
  assert t.fails('select public.timeline_events_delete_guard()'),
    'authenticated called timeline_events_delete_guard';
  perform t.logout();

  perform set_config('role', 'anon', true);
  assert t.fails('select public.timeline_events_delete_guard()'),
    'anon called timeline_events_delete_guard';
  perform t.logout();

  -- 32. Migration 0020: Fixed "first day of us" = 2026-12-22
  assert (select start_date from public.app_settings) = date '2026-12-22',
    'app_settings.start_date must be 2026-12-22';

  perform t.login('A');
  assert t.fails('update public.app_settings set start_date = ''2020-01-01'''),
    'authenticated must not update app_settings.start_date';
  perform public.claim_first_login('Asia/Karachi');
  perform t.logout();

  assert (select start_date from public.app_settings) = date '2026-12-22',
    'claim_first_login must keep start_date fixed at 2026-12-22';

  perform set_config('role', 'anon', true);
  assert t.fails('select public.claim_first_login(''UTC'')'),
    'anon called claim_first_login';
  perform t.logout();

  -- 33. Migration 0021: onThisDayCount counts ONLY published notes and timeline events
  declare
    v_otd_base int;
    v_otd_after_qa int;
    v_otd_after_note int;
    v_otd_q uuid;
  begin
    perform t.login('B');
    v_otd_base := (public.get_corner_snapshot(d0)->>'onThisDayCount')::int;
    perform t.logout();

    select id into v_otd_q
      from public.questions q
     where not exists (select 1 from public.question_answers qa where qa.question_id = q.id)
     limit 1;

    if v_otd_q is not null then
      insert into public.question_answers (question_id, author_id, body, created_at)
      values (v_otd_q, a, 'Historical answer ignored by On This Day', (d0 - interval '1 year') + time '12:00');
    end if;

    perform t.login('B');
    v_otd_after_qa := (public.get_corner_snapshot(d0)->>'onThisDayCount')::int;
    perform t.logout();
    assert v_otd_after_qa = v_otd_base,
      'onThisDayCount must exclude question_answers';

    insert into public.notes (author_id, kind, body, is_draft, created_at)
    values (a, 'sweet', 'Historical sweet note counted by On This Day', false, (d0 - interval '1 year') + time '12:00');

    perform t.login('B');
    v_otd_after_note := (public.get_corner_snapshot(d0)->>'onThisDayCount')::int;
    perform t.logout();
    assert v_otd_after_note = v_otd_base + 1,
      'onThisDayCount must include published notes';

    perform t.login('C');
    assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)),
      'stranger called 0021 get_corner_snapshot';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)),
      'anon called 0021 get_corner_snapshot';
    perform t.logout();
  end;

  -- 34. Migration 0022: C4 recipient-only & per-person unseal, S7 capsule_sealed, storage lock, creator-only edits + S8, S1 RPC, S4 purge
  declare
    v_cap_b uuid;
    v_cap_both uuid;
    v_cap_lock uuid;
    v_tl_sync uuid;
    v_tl_old uuid;
    v_tl_fresh uuid;
    v_purged_cnt int;
    v_otd_rpc int;
    v_otd_snap int;
  begin
    -- C4 + S7: A seals capsule for B -> content-free capsule_sealed emitted, A cannot unseal B's capsule
    perform t.login('A');
    insert into public.capsules("to", title, body, photo_path, voice_path, unlock_at)
      values ('b', 'Top secret title', 'Top secret body', 'capsules/' || a || '/lockpic.webp', 'capsules/' || a || '/lockvoice.webm', now() + interval '1 hour')
      returning id into v_cap_b;
    insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'capsules/' || a || '/lockpic.webp', a);
    insert into storage.objects(bucket_id, name, owner_id) values ('voice', 'capsules/' || a || '/lockvoice.webm', a);
    perform t.logout();

    assert exists (
      select 1 from public.events_feed
       where type = 'capsule_sealed'
         and payload->>'capsule_id' = v_cap_b::text
         and payload::text not like '%Top secret%'
    ), 'capsule_sealed event missing or leaked content';

    -- Unlock v_cap_b -> A (sender) must NOT be able to unseal it; B can
    update public.capsules set unlock_at = now() - interval '1 minute' where id = v_cap_b;
    perform t.login('A');
    assert t.fails(format('update public.capsules set opened_at = now() where id = %L', v_cap_b)),
      'sender must not unseal capsule addressed to other person';
    -- Locked/unlocked storage delete must be blocked via API
    delete from storage.objects where bucket_id = 'memories' and name = 'capsules/' || a || '/lockpic.webp';
    delete from storage.objects where bucket_id = 'voice' and name = 'capsules/' || a || '/lockvoice.webm';
    perform t.logout();
    assert (select count(*) from storage.objects where name in ('capsules/' || a || '/lockpic.webp', 'capsules/' || a || '/lockvoice.webm')) = 2,
      'sender deleted unlocked capsule files via storage API';

    perform t.login('B');
    update public.capsules set opened_b_at = now() where id = v_cap_b;
    perform t.logout();
    assert (select opened_b_at is not null and opened_at is not null from public.capsules where id = v_cap_b),
      'recipient B failed to unseal capsule';

    -- Storage delete blocked after 30-minute window even while still sealed
    perform t.login('A');
    insert into public.capsules("to", body, photo_path, unlock_at)
      values ('b', 'Past window', 'capsules/' || a || '/past30.webp', now() + interval '2 days')
      returning id into v_cap_lock;
    insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'capsules/' || a || '/past30.webp', a);
    perform t.logout();
    update public.capsules set created_at = now() - interval '35 minutes' where id = v_cap_lock;
    perform t.login('A');
    delete from storage.objects where bucket_id = 'memories' and name = 'capsules/' || a || '/past30.webp';
    perform t.logout();
    assert (select count(*) from storage.objects where bucket_id = 'memories' and name = 'capsules/' || a || '/past30.webp') = 1,
      'sender deleted sealed capsule photo after 30m window';

    -- Cleanup deletes capsule_sealed event too
    delete from public.capsules where id = v_cap_lock;
    assert (select count(*) from public.events_feed where type = 'capsule_sealed' and payload->>'capsule_id' = v_cap_lock::text) = 0,
      'deleting capsule must remove its capsule_sealed event';

    -- Per-person reveal on 'both' capsule
    perform t.login('A');
    insert into public.capsules("to", title, body, unlock_at)
      values ('both', 'Shared surprise', 'For both of us', now() + interval '1 hour')
      returning id into v_cap_both;
    perform t.logout();
    update public.capsules set unlock_at = now() - interval '1 minute' where id = v_cap_both;

    perform t.login('A');
    update public.capsules set opened_a_at = now() where id = v_cap_both;
    perform t.logout();
    assert (select opened_a_at is not null and opened_b_at is null and opened_at is null from public.capsules where id = v_cap_both),
      'opening both capsule as A must not mark B or shared opened_at';

    perform t.login('B');
    update public.capsules set opened_b_at = now() where id = v_cap_both;
    perform t.logout();
    assert (select opened_a_at is not null and opened_b_at is not null and opened_at is not null from public.capsules where id = v_cap_both),
      'opening both capsule as B must complete shared opened_at';

    -- S8: editing timeline title updates events_feed payload
    perform t.login('A');
    insert into public.timeline_events(title, event_date, emoji)
      values ('Original title', d0, '🌱')
      returning id into v_tl_sync;
    update public.timeline_events set title = 'Updated title', emoji = '🌸' where id = v_tl_sync;
    perform t.logout();
    assert exists (
      select 1 from public.events_feed
       where type = 'timeline_event'
         and payload->>'timeline_id' = v_tl_sync::text
         and payload->>'title' = 'Updated title'
         and payload->>'emoji' = '🌸'
    ), 'timeline title/emoji edit must sync events_feed';

    -- S1: on_this_day_count matches get_corner_snapshot
    perform t.login('B');
    v_otd_rpc := public.on_this_day_count(d0, 'UTC');
    v_otd_snap := (public.get_corner_snapshot(d0)->>'onThisDayCount')::int;
    perform t.logout();
    assert v_otd_rpc = v_otd_snap, 'on_this_day_count must match get_corner_snapshot';

    -- S4: server-clock purge deletes only expired soft-deleted rows
    perform t.login('A');
    insert into public.timeline_events(title, event_date) values ('Old del', d0) returning id into v_tl_old;
    insert into public.timeline_events(title, event_date) values ('Fresh del', d0) returning id into v_tl_fresh;
    update public.timeline_events set deleted_at = now() where id in (v_tl_old, v_tl_fresh);
    perform t.logout();
    update public.timeline_events set deleted_at = now() - interval '30 seconds' where id = v_tl_old;

    perform t.login('A');
    select count(*) into v_purged_cnt from public.purge_expired_soft_deleted_memories(12);
    perform t.logout();
    assert v_purged_cnt >= 1, 'purge_expired_soft_deleted_memories did not purge expired row';
    assert (select count(*) from public.timeline_events where id = v_tl_old) = 0, 'expired soft-deleted row survived purge';
    assert (select count(*) from public.timeline_events where id = v_tl_fresh) = 1, 'fresh soft-deleted row was purged early';

    -- Privilege hygiene for 0022 functions
    perform t.login('A');
    assert t.fails('select public.timeline_events_sync_events_trg()'), 'authenticated called timeline_events_sync_events_trg';
    perform t.logout();

    perform t.login('C');
    assert t.fails(format('select public.on_this_day_count(%L::date, ''UTC'')', d0)), 'stranger called on_this_day_count';
    assert t.fails('select * from public.purge_expired_soft_deleted_memories(12)'), 'stranger called purge_expired_soft_deleted_memories';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.on_this_day_count(%L::date, ''UTC'')', d0)), 'anon called on_this_day_count';
    assert t.fails(format('select * from public.on_this_day_memories(%L::date, ''UTC'')', d0)), 'anon called on_this_day_memories';
    assert t.fails('select * from public.purge_expired_soft_deleted_memories(12)'), 'anon called purge_expired_soft_deleted_memories';
    assert t.fails('select public.timeline_events_sync_events_trg()'), 'anon called timeline_events_sync_events_trg';
    perform t.logout();
  end;

  -- 35. Migration 0023: Play Together & Adventures & Dreams (35a, 35c-35h; 35b puzzles removed by 0028)
  declare
    v_qq uuid;
    v_qq_ids uuid[];
    v_qa_del uuid;
    v_tot uuid;
    v_tot_ids uuid[];
    v_goal uuid;
    v_goal_row public.goals;
    v_goal_done_at timestamptz;
    v_bp uuid;
    v_adv uuid;
    v_wl uuid;
    v_snap jsonb;
  begin
    -- 35a. quiz_questions + quiz_answers: seeds, unique triplet, scoped hidden-until-both, answer/guess guard, finality, 5/day cap, delete cleanup
    assert (select count(*) from public.quiz_questions) >= 20, 'expected at least 20 seeded quiz questions';
    select array_agg(id order by created_at) into v_qq_ids from (select id, created_at from public.quiz_questions limit 6) s;
    v_qq := v_qq_ids[1];

    perform t.login('A');
    -- Wrong field rejected: guess when about_id = auth.uid()
    assert t.fails(format('insert into public.quiz_answers(question_id, about_id, guess) values (%L, %L, ''tea'')', v_qq, a)),
      'about self must require non-empty answer';
    -- Wrong field rejected: answer when about_id <> auth.uid()
    assert t.fails(format('insert into public.quiz_answers(question_id, about_id, answer) values (%L, %L, ''coffee'')', v_qq, b)),
      'about other must require non-empty guess';
    insert into public.quiz_answers(question_id, about_id, answer, guess)
      values (v_qq, a, 'Chai', 'should be cleared') returning id into v_qa_del;
    assert (select guess is null from public.quiz_answers where id = v_qa_del), 'guess must be cleared when answering about self';
    -- Duplicate (question_id, about_id, answered_by) rejected
    assert t.fails(format('insert into public.quiz_answers(question_id, about_id, answer) values (%L, %L, ''Coffee'')', v_qq, a)),
      'duplicate quiz_answers triplet accepted';
    -- Submitted row locked
    assert t.fails(format('update public.quiz_answers set answer = ''Changed'' where id = %L', v_qa_del)),
      'submitted quiz answer must be locked';
    perform t.logout();

    -- B answers about B; A answered about A MUST NOT let A peek at B's answer about B, and B MUST NOT peek at A's answer about A
    perform t.login('B');
    assert t.n(format('select count(*) from public.quiz_answers where question_id = %L and about_id = %L', v_qq, a)) = 0,
      'B saw A answer about A before guessing';
    insert into public.quiz_answers(question_id, about_id, answer) values (v_qq, b, 'Cocoa');
    assert t.n(format('select count(*) from public.quiz_answers where question_id = %L and about_id = %L', v_qq, a)) = 0,
      'B answering about B must NOT reveal A answer about A';
    -- Now B guesses about A -> both rows for (v_qq, a) become visible!
    insert into public.quiz_answers(question_id, about_id, guess) values (v_qq, a, 'Chai');
    assert t.n(format('select count(*) from public.quiz_answers where question_id = %L and about_id = %L', v_qq, a)) = 2,
      'B should see both rows for (q, a) after guessing';
    perform t.logout();

    perform t.login('A');
    assert t.n(format('select count(*) from public.quiz_answers where question_id = %L and about_id = %L', v_qq, b)) = 0,
      'A answering about A must NOT reveal B answer about B';
    -- Submit 5 more quiz answers by A (total 6 today) -> stars capped at 5/local day
    insert into public.quiz_answers(question_id, about_id, answer) values
      (v_qq_ids[2], a, 'ans2'),
      (v_qq_ids[3], a, 'ans3'),
      (v_qq_ids[4], a, 'ans4'),
      (v_qq_ids[5], a, 'ans5'),
      (v_qq_ids[6], a, 'ans6');
    perform t.logout();
    assert (select count(*) from public.star_ledger where user_id = a and reason = 'quiz_answer') = 5,
      'quiz_answer stars must cap at 5 per local day';
    assert exists (select 1 from public.events_feed where type = 'quiz_answered' and payload->>'answer_id' = v_qa_del::text),
      'quiz_answered event missing';
    delete from public.quiz_answers where id = v_qa_del;
    assert (select count(*) from public.events_feed where type = 'quiz_answered' and payload->>'answer_id' = v_qa_del::text) = 0,
      'deleting quiz_answers row must remove quiz_answered event';

    -- 35c. this_or_that_pairs + this_or_that_choices: seeds, hidden-until-both, locked choice, match event, 5/day cap, delete cleanup
    assert (select count(*) from public.this_or_that_pairs) >= 24, 'expected at least 24 seeded this_or_that pairs';
    select array_agg(id order by created_at) into v_tot_ids from (select id, created_at from public.this_or_that_pairs limit 6) s;
    v_tot := v_tot_ids[1];

    perform t.login('A');
    insert into public.this_or_that_choices(pair_id, choice) values (v_tot, 'a');
    assert t.fails(format('update public.this_or_that_choices set choice = ''b'' where pair_id = %L and user_id = %L', v_tot, a)),
      'choice must be locked once picked';
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.this_or_that_choices where pair_id = %L', v_tot)) = 0,
      'B saw A choice before choosing';
    insert into public.this_or_that_choices(pair_id, choice) values (v_tot, 'a');
    assert t.n(format('select count(*) from public.this_or_that_choices where pair_id = %L', v_tot)) = 2,
      'B should see both choices after picking';
    perform t.logout();
    assert exists (select 1 from public.events_feed where type = 'this_or_that_match' and payload->>'pair_id' = v_tot::text),
      'this_or_that_match event missing';

    perform t.login('A');
    insert into public.this_or_that_choices(pair_id, choice) values
      (v_tot_ids[2], 'a'),
      (v_tot_ids[3], 'b'),
      (v_tot_ids[4], 'a'),
      (v_tot_ids[5], 'b'),
      (v_tot_ids[6], 'a');
    perform t.logout();
    assert (select count(*) from public.star_ledger where user_id = a and reason = 'this_or_that') = 5,
      'this_or_that stars must cap at 5 per local day';

    delete from public.this_or_that_choices where pair_id = v_tot;
    assert (select count(*) from public.events_feed where type = 'this_or_that_match' and payload->>'pair_id' = v_tot::text) = 0,
      'deleting this_or_that choice must clean up match event';

    -- 35d. goals: stage 0..4, sticky completed_at, water_goal RPC, event + cleanup
    perform t.login('A');
    insert into public.goals(title, target, progress, plant_type)
      values ('Grow lavender', 4, 0, 'lavender')
      returning id into v_goal;
    select * into v_goal_row from public.water_goal(v_goal);
    assert v_goal_row.progress = 1 and v_goal_row.stage = 1 and v_goal_row.completed_at is null, 'water_goal step 1 wrong';
    perform t.logout();
    update public.goals set last_watered_a = now() - interval '61 minutes' where id = v_goal;
    perform t.login('A');
    perform public.water_goal(v_goal);
    perform t.logout();
    update public.goals set last_watered_a = now() - interval '61 minutes' where id = v_goal;
    perform t.login('A');
    perform public.water_goal(v_goal);
    perform t.logout();
    update public.goals set last_watered_a = now() - interval '61 minutes' where id = v_goal;
    perform t.login('A');
    select * into v_goal_row from public.water_goal(v_goal);
    assert v_goal_row.progress = 4 and v_goal_row.stage = 4 and v_goal_row.completed_at is not null, 'water_goal completion wrong';
    v_goal_done_at := v_goal_row.completed_at;
    -- Watering again is a no-op and completed_at is sticky
    select * into v_goal_row from public.water_goal(v_goal);
    assert v_goal_row.progress = 4 and v_goal_row.completed_at = v_goal_done_at, 'completed goal changed on extra water';
    assert t.fails(format('update public.goals set progress = 1, completed_at = null where id = %L', v_goal)),
      'direct authenticated update to goals.progress/completed_at must be rejected';
    assert (select progress = 4 and completed_at = v_goal_done_at from public.goals where id = v_goal),
      'completed_at and progress must be sticky once bloomed';
    assert exists (select 1 from public.events_feed where type = 'goal_completed' and payload->>'goal_id' = v_goal::text),
      'goal_completed event missing';
    assert t.fails(format('delete from public.goals where id = %L', v_goal)),
      'bloomed goal must not be deletable by authenticated user (C5)';
    perform t.logout();
    delete from public.goals where id = v_goal;
    assert (select count(*) from public.events_feed where type = 'goal_completed' and payload->>'goal_id' = v_goal::text) = 0,
      'deleting goal must clean up goal_completed event';

    -- 35e. bucket_places + storage folder rules + visited + delete cleanup
    perform t.login('A');
    assert t.fails('insert into public.bucket_places(title, lat, lng) values (''Bad lat'', 91, 0)'), 'lat > 90 accepted';
    assert t.fails('insert into public.bucket_places(title, lat, lng) values (''Bad lng'', 0, -181)'), 'lng < -180 accepted';
    assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'bucket/' || b || '/hijack.webp', a)),
      'A uploaded bucket photo to B folder';
    insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'bucket/' || a || '/kyoto.webp', a);
    insert into public.bucket_places(title, lat, lng, status, photo_path)
      values ('Kyoto', 35.01, 135.76, 'dreaming', 'bucket/' || a || '/kyoto.webp')
      returning id into v_bp;
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', 'bucket/' || a || '/kyoto.webp')) = 1,
      'B could not open linked bucket photo';
    delete from public.bucket_places where id = v_bp;
    perform t.logout();
    assert (select count(*) from public.bucket_places where id = v_bp) = 1, 'B deleted A bucket place';

    perform t.login('A');
    update public.bucket_places set status = 'visited' where id = v_bp;
    assert (select visited_on is not null from public.bucket_places where id = v_bp), 'marking visited must set visited_on';
    assert exists (select 1 from public.events_feed where type = 'bucket_visited' and payload->>'bucket_id' = v_bp::text),
      'bucket_visited event missing';
    delete from public.bucket_places where id = v_bp;
    perform t.logout();
    assert (select count(*) from public.events_feed where type in ('bucket_place', 'bucket_visited') and payload->>'bucket_id' = v_bp::text) = 0,
      'deleting bucket place must clean up events';

    -- 35f. adventure_ideas: role-scoped ratings, storage folder rules, done_on, delete cleanup
    perform t.login('A');
    assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'adventures/' || b || '/hijack.webp', a)),
      'A uploaded adventure photo to B folder';
    insert into storage.objects(bucket_id, name, owner_id) values ('memories', 'adventures/' || a || '/picnic.webp', a);
    assert t.fails('insert into public.adventure_ideas(title, category, rating_b) values (''Bad'', ''cozy'', 5)'),
      'role a set rating_b on insert';
    insert into public.adventure_ideas(title, category, long_distance_ok, photo_path, rating_a)
      values ('Stargaze picnic', 'cozy', false, 'adventures/' || a || '/picnic.webp', 5)
      returning id into v_adv;
    assert t.fails(format('update public.adventure_ideas set rating_b = 4 where id = %L', v_adv)),
      'role a updated rating_b';
    perform t.logout();

    perform t.login('B');
    assert t.fails(format('update public.adventure_ideas set rating_a = 1 where id = %L', v_adv)),
      'role b updated rating_a';
    update public.adventure_ideas set rating_b = 4, status = 'done' where id = v_adv;
    perform t.logout();
    assert (select rating_a = 5 and rating_b = 4 and done_on is not null from public.adventure_ideas where id = v_adv),
      'adventure ratings or done_on missing';
    assert exists (select 1 from public.events_feed where type = 'adventure_done' and payload->>'adventure_id' = v_adv::text),
      'adventure_done event missing';
    perform t.login('A');
    delete from public.adventure_ideas where id = v_adv;
    perform t.logout();
    assert (select count(*) from public.events_feed where type = 'adventure_done' and payload->>'adventure_id' = v_adv::text) = 0,
      'deleting adventure must clean up event';

    -- 35g. wishlist_items: javascript: URL blocked, partner got_it only when revealed
    perform t.login('A');
    assert t.fails('insert into public.wishlist_items(title, link) values (''XSS'', ''javascript:alert(1)'')'),
      'javascript: link accepted on wishlist_items';
    insert into public.wishlist_items(title, link, occasion, revealed)
      values ('Cozy scarf', 'https://example.com/scarf', 'Winter', false)
      returning id into v_wl;
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.wishlist_items where id = %L', v_wl)) = 0,
      'B saw unrevealed wishlist item';
    perform t.logout();

    perform t.login('A');
    update public.wishlist_items set revealed = true where id = v_wl;
    perform t.logout();

    perform t.login('B');
    -- Direct UPDATE by non-owner is now completely blocked by RLS (policy dropped in 0027)
    update public.wishlist_items set title = 'Hacked' where id = v_wl;
    update public.wishlist_items set revealed = false where id = v_wl;
    perform t.logout();
    assert (select title = 'Cozy scarf' and revealed = true and got_it = false from public.wishlist_items where id = v_wl),
      'B mutated revealed wishlist item directly';
    perform t.login('B');
    perform public.request_wishlist_fulfill(v_wl);
    perform t.logout();
    perform t.login('A');
    perform public.respond_wishlist_fulfill(v_wl, true);
    perform t.logout();
    assert (select got_it = true and fulfilled_at is not null from public.wishlist_items where id = v_wl), 'A could not approve revealed wishlist fulfillment';

    -- 35h. get_corner_snapshot Phase 7 counts + privilege hygiene
    perform t.login('A');
    insert into public.goals(title, target, progress, plant_type)
      values ('Snapshot active goal', 3, 0, 'sprout') returning id into v_goal;
    insert into public.bucket_places(title, lat, lng, status)
      values ('Snapshot dreaming place', 48.85, 2.35, 'dreaming') returning id into v_bp;
    insert into public.wishlist_items(title, revealed, got_it)
      values ('Snapshot revealed wish', true, false) returning id into v_wl;
    perform t.logout();

    perform t.login('B');
    v_snap := public.get_corner_snapshot(d0);
    perform t.logout();
    assert v_snap ? 'quizWaiting' and v_snap ? 'thisOrThatWaiting'
       and v_snap ? 'activeGoals' and v_snap ? 'bucketDreaming' and v_snap ? 'revealedWishlistForMe',
      'get_corner_snapshot missing Phase 7 keys';
    assert (v_snap->>'quizWaiting')::int >= 5, 'expected quizWaiting >= 5 for B, got ' || coalesce(v_snap->>'quizWaiting', 'null');
    assert (v_snap->>'thisOrThatWaiting')::int >= 5, 'expected thisOrThatWaiting >= 5 for B, got ' || coalesce(v_snap->>'thisOrThatWaiting', 'null');
    assert (v_snap->>'activeGoals')::int >= 1, 'expected activeGoals >= 1';
    assert (v_snap->>'bucketDreaming')::int >= 1, 'expected bucketDreaming >= 1';
    assert (v_snap->>'revealedWishlistForMe')::int >= 1, 'expected revealedWishlistForMe >= 1';

    -- Stranger C & anon blocked from Phase 7 RPCs & internal triggers
    perform t.login('A');
    assert t.fails('select public.quiz_answers_guard()'), 'authenticated called quiz_answers_guard';
    assert t.fails('select public.goals_guard()'), 'authenticated called goals_guard';
    assert t.fails('select public.wishlist_items_guard()'), 'authenticated called wishlist_items_guard';
    perform t.logout();

    perform t.login('C');
    assert t.fails(format('select public.water_goal(%L)', gen_random_uuid())), 'stranger called water_goal';
    assert t.fails(format('select public.snapshot_play_adventures(%L, %L::date, now())', a, d0)), 'stranger called snapshot_play_adventures';
    assert t.fails(format('select public.get_corner_snapshot(%L::date)', d0)), 'stranger called get_corner_snapshot';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.water_goal(%L)', gen_random_uuid())), 'anon called water_goal';
    assert t.fails(format('select public.snapshot_play_adventures(%L, %L::date, now())', a, d0)), 'anon called snapshot_play_adventures';
    assert t.fails('select public.quiz_answers_events_trg()'), 'anon called quiz_answers_events_trg';
    assert t.fails('select public.goals_events_trg()'), 'anon called goals_events_trg';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 36: Phase 7 romantic polish (0024_phase7_romantic_polish.sql)
  -- =========================================================================
  declare
    v_rom_quiz int := 0;
    v_boring_left int := 0;
    v_rom_tot int := 0;
    v_adv_id uuid;
  begin
    -- Romantic quiz seeds exist and unanswered boring seeds were removed
    select count(*)::int into v_rom_quiz
      from public.quiz_questions
     where created_by is null
       and category = 'romantic';
    assert v_rom_quiz >= 10, 'expected >= 10 romantic seeded quiz questions, got ' || v_rom_quiz;

    select count(*)::int into v_boring_left
      from public.quiz_questions q
     where q.created_by is null
       and lower(btrim(q.text)) in (
         'which flower or plant feels the most like me?',
         'if i woke up with an unexpected day off, how would i spend the morning?',
         'if i could learn one cozy hobby overnight, which one would it be?',
         'which fictional pet or sidekick matches my chaotic energy?',
         'if i were a weather forecast, what would my sunny-to-sleepy label be?',
         'what random skill am i secretly proud of?',
         'if i had a superpower only useful on weekends, what would i pick?'
       )
       and not exists (select 1 from public.quiz_answers qa where qa.question_id = q.id);
    assert v_boring_left = 0, 'expected 0 unanswered boring seeded quiz questions, got ' || v_boring_left;

    -- Cute romantic This or That pairs exist
    select count(*)::int into v_rom_tot
      from public.this_or_that_pairs
     where lower(btrim(option_a)) in ('long cuddles', 'forehead kisses', 'slow kisses', 'holding hands everywhere')
       and created_by is null;
    assert v_rom_tot >= 4, 'expected romantic This or That pairs, got ' || v_rom_tot;

    -- Expanded adventure_ideas categories accept romantic/date_night/travel/movies/games/other and reject invalid
    perform t.login('A');
    insert into public.adventure_ideas(title, category) values ('Candlelight roof', 'romantic') returning id into v_adv_id;
    insert into public.adventure_ideas(title, category) values ('Bistro evening', 'date_night') returning id into v_adv_id;
    insert into public.adventure_ideas(title, category) values ('Weekend getaway', 'travel') returning id into v_adv_id;
    insert into public.adventure_ideas(title, category) values ('Cozy film night', 'movies') returning id into v_adv_id;
    insert into public.adventure_ideas(title, category) values ('Card duel', 'games') returning id into v_adv_id;
    insert into public.adventure_ideas(title, category) values ('Surprise idea', 'other') returning id into v_adv_id;
    assert t.fails(
      'insert into public.adventure_ideas(title, category) values (''Bad cat'', ''not_a_real_cat'')'
    ), 'invalid adventure category should be rejected';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 37: Secret Wishlist 24h edit/delete windows & irreversible reveal
  -- (0025_wishlist_windows_irreversible_reveal.sql)
  -- =========================================================================
  declare
    v_w_fresh uuid;
    v_w_old_priv uuid;
    v_w_old_rev uuid;
  begin
    -- Fresh private wish can be edited within 24h
    perform t.login('A');
    insert into public.wishlist_items(title, note, revealed)
      values ('Fresh wish', 'Initial note', false)
      returning id into v_w_fresh;
    update public.wishlist_items set title = 'Fresh wish edited', note = 'Updated note' where id = v_w_fresh;
    assert (select title from public.wishlist_items where id = v_w_fresh) = 'Fresh wish edited',
      'owner should be able to edit fresh private wish';

    -- Revealing locks content edits and cannot be undone, but delete within 24h still works
    update public.wishlist_items set revealed = true where id = v_w_fresh;
    assert t.fails(format('update public.wishlist_items set revealed = false where id = %L', v_w_fresh)),
      'owner hid an already revealed wish';
    assert t.fails(format('update public.wishlist_items set title = ''Edited after reveal'' where id = %L', v_w_fresh)),
      'owner edited title of revealed wish';
    assert t.fails(format('update public.wishlist_items set note = ''Edited note'' where id = %L', v_w_fresh)),
      'owner edited note of revealed wish';
    assert t.fails(format('update public.wishlist_items set occasion = ''Birthday'' where id = %L', v_w_fresh)),
      'owner edited occasion of revealed wish';
    delete from public.wishlist_items where id = v_w_fresh;
    assert not exists (select 1 from public.wishlist_items where id = v_w_fresh),
      'owner should be able to delete wish within 24h';

    -- Create two wishes and backdate them >24h as ownerless SQL (simulating elapsed time)
    insert into public.wishlist_items(title, revealed) values ('Old private wish', false) returning id into v_w_old_priv;
    insert into public.wishlist_items(title, revealed) values ('Old revealed wish', true) returning id into v_w_old_rev;
    perform t.logout();

    update public.wishlist_items set created_at = now() - interval '25 hours' where id in (v_w_old_priv, v_w_old_rev);

    perform t.login('A');
    -- S-39: unrevealed private wishes can be edited anytime until revealed
    update public.wishlist_items set title = 'Updated private wish' where id = v_w_old_priv;
    assert (select title from public.wishlist_items where id = v_w_old_priv) = 'Updated private wish',
      'owner should edit unrevealed private wish after 24h (S-39)';
    assert t.fails(format('delete from public.wishlist_items where id = %L', v_w_old_rev)),
      'owner deleted revealed wish after 24h';
    -- Revealing a >24h private wish is still allowed
    update public.wishlist_items set revealed = true where id = v_w_old_priv;
    assert (select revealed from public.wishlist_items where id = v_w_old_priv) = true,
      'owner should still be able to reveal a private wish after 24h';
    assert t.fails('select public.wishlist_items_delete_guard()'),
      'authenticated called wishlist_items_delete_guard';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails('select public.wishlist_items_delete_guard()'),
      'anon called wishlist_items_delete_guard';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 38: Shared delete on adventure_ideas (0026)
  -- =========================================================================
  declare
    v_adv_shared uuid;
  begin
    perform t.login('A');
    insert into public.adventure_ideas(title, category, long_distance_ok, status)
      values ('Shared LD movie night', 'movies', true, 'done')
      returning id into v_adv_shared;
    perform t.logout();

    -- Stranger C still cannot delete
    perform t.login('C');
    delete from public.adventure_ideas where id = v_adv_shared;
    perform t.logout();
    assert exists (select 1 from public.adventure_ideas where id = v_adv_shared),
      'stranger C deleted shared adventure idea';

    -- Member B CAN delete A's adventure idea and cleans up adventure_done event
    perform t.login('B');
    delete from public.adventure_ideas where id = v_adv_shared;
    perform t.logout();
    assert not exists (select 1 from public.adventure_ideas where id = v_adv_shared),
      'member B could not delete shared adventure idea';
    assert not exists (
      select 1 from public.events_feed
       where type = 'adventure_done' and payload->>'adventure_id' = v_adv_shared::text
    ), 'shared adventure delete did not clean up events_feed';
  end;

  -- =========================================================================
  -- Section 39: Wishlist fulfillment approval & irreversible completion (0027)
  -- =========================================================================
  declare
    v_wl_priv uuid;
    v_wl_rev  uuid;
  begin
    perform t.login('A');
    insert into public.wishlist_items(title, revealed) values ('Priv fulfill test', false) returning id into v_wl_priv;
    insert into public.wishlist_items(title, revealed) values ('Rev fulfill test', true) returning id into v_wl_rev;
    -- Owner cannot request fulfillment on own wish
    assert t.fails(format('select public.request_wishlist_fulfill(%L)', v_wl_rev)),
      'owner requested fulfillment on own wish';
    perform t.logout();

    -- Partner cannot bypass approval via direct got_it update or request unrevealed item
    perform t.login('B');
    update public.wishlist_items set got_it = true where id = v_wl_rev;
    assert (select got_it = false from public.wishlist_items where id = v_wl_rev),
      'partner bypassed approval via direct update';
    assert t.fails(format('select public.request_wishlist_fulfill(%L)', v_wl_priv)),
      'partner requested fulfillment on unrevealed wish';

    -- Partner requests fulfillment -> stays incomplete until owner approves
    perform public.request_wishlist_fulfill(v_wl_rev);
    assert coalesce(current_setting('olc.wishlist_fulfill', true), '0') = '0',
      'olc.wishlist_fulfill flag leaked after request_wishlist_fulfill';
    assert (select got_it = false and fulfill_requested_by = b and fulfill_requested_at is not null
              from public.wishlist_items where id = v_wl_rev),
      'request must set fulfill_requested_by without completing';
    assert t.fails(format('select public.respond_wishlist_fulfill(%L, true)', v_wl_rev)),
      'partner approved own fulfillment request';
    -- Requester can cancel
    perform public.respond_wishlist_fulfill(v_wl_rev, false);
    assert (select fulfill_requested_by is null and got_it = false from public.wishlist_items where id = v_wl_rev),
      'partner cancel must clear pending request';
    -- Re-request for owner decline test
    perform public.request_wishlist_fulfill(v_wl_rev);
    perform t.logout();

    -- Owner declines, then cannot approve without a request
    perform t.login('A');
    perform public.respond_wishlist_fulfill(v_wl_rev, false);
    assert (select fulfill_requested_by is null and got_it = false from public.wishlist_items where id = v_wl_rev),
      'owner decline must clear request';
    assert t.fails(format('select public.respond_wishlist_fulfill(%L, true)', v_wl_rev)),
      'owner approved with no pending request';
    perform t.logout();

    -- Partner re-requests, owner approves -> permanent & irreversible
    perform t.login('B');
    perform public.request_wishlist_fulfill(v_wl_rev);
    perform t.logout();

    perform t.login('A');
    perform public.respond_wishlist_fulfill(v_wl_rev, true);
    assert (select got_it = true and fulfilled_at is not null and fulfill_requested_by is null
              from public.wishlist_items where id = v_wl_rev),
      'owner approval must mark wish fulfilled and clear request';
    assert t.fails(format('update public.wishlist_items set got_it = false where id = %L', v_wl_rev)),
      'owner reverted completed wish';
    assert t.fails(format('select public.respond_wishlist_fulfill(%L, false)', v_wl_rev)),
      'owner reversed completed wish via RPC';
    perform t.logout();

    perform t.login('B');
    assert t.fails(format('select public.request_wishlist_fulfill(%L)', v_wl_rev)),
      'partner requested fulfillment on already completed wish';
    perform t.logout();

    -- Stranger C and anon blocked
    perform t.login('C');
    assert t.fails(format('select public.request_wishlist_fulfill(%L)', v_wl_rev)),
      'stranger called request_wishlist_fulfill';
    assert t.fails(format('select public.respond_wishlist_fulfill(%L, true)', v_wl_rev)),
      'stranger called respond_wishlist_fulfill';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.request_wishlist_fulfill(%L)', v_wl_rev)),
      'anon called request_wishlist_fulfill';
    assert t.fails(format('select public.respond_wishlist_fulfill(%L, true)', v_wl_rev)),
      'anon called respond_wishlist_fulfill';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 40: Co-op Puzzles removed (0028_remove_coop_puzzles.sql)
  -- =========================================================================
  declare
    v_snap jsonb;
  begin
    assert to_regclass('public.puzzles') is null, 'public.puzzles table should be dropped';
    assert to_regclass('public.puzzle_messages') is null, 'public.puzzle_messages table should be dropped';
    assert not exists (
      select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('get_coop_puzzles', 'solve_coop_puzzle', 'puzzles_guard', 'puzzles_cleanup_events_trg')
    ), 'co-op puzzle functions should be dropped';
    assert (select count(*) from public.events_feed where type = 'puzzle_solved') = 0,
      'stale puzzle_solved events should be removed';

    perform t.login('B');
    v_snap := public.get_corner_snapshot(d0);
    perform t.logout();
    assert not (v_snap ? 'puzzlesUnsolved'), 'get_corner_snapshot must not include puzzlesUnsolved';
    assert v_snap ? 'quizWaiting' and v_snap ? 'thisOrThatWaiting',
      'get_corner_snapshot must keep quizWaiting and thisOrThatWaiting';
  end;

  -- =========================================================================
  -- Section 41: Phase 7 audit hardening (0029_phase7_audit_hardening.sql)
  -- =========================================================================
  declare
    v_cq uuid;
    v_cp uuid;
    v_g_lock uuid;
    v_g_row public.goals;
    v_wl_pend uuid;
    v_wl_done uuid;
    v_snap jsonb;
    v_adv_photo uuid;
    v_bp_photo uuid;
  begin
    -- 41a. Direct authenticated DELETE blocked on quiz_answers & this_or_that_choices,
    --      while deleting a custom parent row still cascades and cleans up events_feed.
    perform t.login('A');
    insert into public.quiz_questions(text, category) values ('Cascade test question?', 'silly') returning id into v_cq;
    insert into public.quiz_answers(question_id, about_id, answer) values (v_cq, a, 'Marshmallow');
    assert t.fails(format('delete from public.quiz_answers where question_id = %L', v_cq)),
      'authenticated user must not directly delete quiz_answers';

    insert into public.this_or_that_pairs(option_a, option_b) values ('Waffles test', 'Pancakes test') returning id into v_cp;
    insert into public.this_or_that_choices(pair_id, choice) values (v_cp, 'a');
    assert t.fails(format('delete from public.this_or_that_choices where pair_id = %L', v_cp)),
      'authenticated user must not directly delete this_or_that_choices';
    perform t.logout();

    perform t.login('B');
    insert into public.this_or_that_choices(pair_id, choice) values (v_cp, 'a');
    perform t.logout();

    assert exists (select 1 from public.events_feed where type = 'quiz_answered' and payload->>'question_id' = v_cq::text),
      'quiz_answered event missing before cascade delete';
    assert exists (select 1 from public.events_feed where type = 'this_or_that_match' and payload->>'pair_id' = v_cp::text),
      'this_or_that_match event missing before cascade delete';

    perform t.login('A');
    delete from public.quiz_questions where id = v_cq;
    assert t.fails(format('delete from public.this_or_that_pairs where id = %L', v_cp)),
      'pair answered by partner B must not be deletable by A (C5)';
    perform t.logout();
    delete from public.this_or_that_pairs where id = v_cp;
    assert (select count(*) from public.events_feed where type = 'quiz_answered' and payload->>'question_id' = v_cq::text) = 0,
      'cascade delete on quiz_questions did not clean up quiz_answered event';
    assert (select count(*) from public.events_feed where type = 'this_or_that_match' and payload->>'pair_id' = v_cp::text) = 0,
      'cascade delete on this_or_that_pairs did not clean up this_or_that_match event';

    -- 41b. Direct authenticated INSERT/UPDATE on goals cannot bypass water_goal().
    perform t.login('A');
    insert into public.goals(title, target, progress, stage, completed_at)
      values ('No shortcut goal', 3, 3, 4, now())
      returning id into v_g_lock;
    assert (select progress = 0 and stage = 0 and completed_at is null from public.goals where id = v_g_lock),
      'authenticated goal INSERT must clamp progress/stage/completed_at to 0/0/null';
    assert t.fails(format('update public.goals set progress = 3 where id = %L', v_g_lock)),
      'direct authenticated update to goals.progress must fail';
    assert t.fails(format('update public.goals set target = 1 where id = %L', v_g_lock)),
      'direct authenticated update to goals.target must fail';
    assert t.fails(format('update public.goals set stage = 4 where id = %L', v_g_lock)),
      'direct authenticated update to goals.stage must fail';
    assert t.fails(format('update public.goals set completed_at = now() where id = %L', v_g_lock)),
      'direct authenticated update to goals.completed_at must fail';
    select * into v_g_row from public.water_goal(v_g_lock);
    assert v_g_row.progress = 1, 'water_goal must still increment progress';
    assert coalesce(current_setting('olc.goal_water', true), '0') = '0',
      'olc.goal_water flag leaked after water_goal';
    delete from public.goals where id = v_g_lock;
    perform t.logout();

    -- 41c. Wishlist cannot be deleted within 24h when pending approval or completed;
    --      get_corner_snapshot reports wishlistFulfillPending accurately.
    perform t.login('A');
    insert into public.wishlist_items(title, revealed) values ('Pending delete lock', true) returning id into v_wl_pend;
    insert into public.wishlist_items(title, revealed) values ('Completed delete lock', true) returning id into v_wl_done;
    perform t.logout();

    perform t.login('B');
    perform public.request_wishlist_fulfill(v_wl_pend);
    perform public.request_wishlist_fulfill(v_wl_done);
    perform t.logout();

    perform t.login('A');
    v_snap := public.get_corner_snapshot(d0);
    assert (v_snap->>'wishlistFulfillPending')::int >= 2,
      'get_corner_snapshot must report pending wishlist fulfillment requests';
    assert t.fails(format('delete from public.wishlist_items where id = %L', v_wl_pend)),
      'owner deleted wish while fulfillment request was pending';
    perform public.respond_wishlist_fulfill(v_wl_pend, false);
    perform public.respond_wishlist_fulfill(v_wl_done, true);
    assert t.fails(format('delete from public.wishlist_items where id = %L', v_wl_done)),
      'owner deleted completed wish within 24h';
    delete from public.wishlist_items where id = v_wl_pend;
    v_snap := public.get_corner_snapshot(d0);
    assert (v_snap->>'wishlistFulfillPending')::int = 0,
      'wishlistFulfillPending should drop to 0 after respond_wishlist_fulfill';
    perform t.logout();

    -- 41d. Cross-owner storage cleanup allowed for adventures/ and bucket/ ONLY after DB row is deleted.
    perform t.login('A');
    insert into storage.objects(bucket_id, name, owner_id)
      values ('memories', 'adventures/' || a || '/shared-del.webp', a);
    insert into public.adventure_ideas(title, category, status, photo_path)
      values ('Shared photo adventure', 'cozy', 'done', 'adventures/' || a || '/shared-del.webp')
      returning id into v_adv_photo;
    insert into storage.objects(bucket_id, name, owner_id)
      values ('memories', 'bucket/' || a || '/shared-del.webp', a);
    insert into public.bucket_places(title, lat, lng, status, photo_path)
      values ('Shared photo place', 35.0, 135.0, 'visited', 'bucket/' || a || '/shared-del.webp')
      returning id into v_bp_photo;
    perform t.logout();

    perform t.login('B');
    -- Still referenced by live row -> partner B cannot delete storage object
    delete from storage.objects where bucket_id = 'memories' and name = 'adventures/' || a || '/shared-del.webp';
    assert exists (select 1 from storage.objects where bucket_id = 'memories' and name = 'adventures/' || a || '/shared-del.webp'),
      'partner B deleted referenced adventure photo';
    delete from storage.objects where bucket_id = 'memories' and name = 'bucket/' || a || '/shared-del.webp';
    assert exists (select 1 from storage.objects where bucket_id = 'memories' and name = 'bucket/' || a || '/shared-del.webp'),
      'partner B deleted referenced bucket photo';
    -- Delete DB rows -> partner B can now clean up unreferenced storage objects
    delete from public.adventure_ideas where id = v_adv_photo;
    delete from storage.objects where bucket_id = 'memories' and name = 'adventures/' || a || '/shared-del.webp';
    assert not exists (select 1 from storage.objects where bucket_id = 'memories' and name = 'adventures/' || a || '/shared-del.webp'),
      'partner B could not clean up unreferenced adventure photo after deleting card';
    perform t.logout();

    perform t.login('A');
    delete from public.bucket_places where id = v_bp_photo;
    perform t.logout();
    perform t.login('B');
    delete from storage.objects where bucket_id = 'memories' and name = 'bucket/' || a || '/shared-del.webp';
    assert not exists (select 1 from storage.objects where bucket_id = 'memories' and name = 'bucket/' || a || '/shared-del.webp'),
      'partner B could not clean up unreferenced bucket photo after row deleted';
    perform t.logout();

    -- 41e. award_stars_capped is internal and revoked from authenticated, stranger C, and anon.
    perform t.login('A');
    assert t.fails(format('select public.award_stars_capped(%L, 5, ''quiz_answer'', ''quiz_answers'', %L, 5)', a, gen_random_uuid())),
      'authenticated user called internal award_stars_capped';
    perform t.logout();
    perform t.login('C');
    assert t.fails(format('select public.award_stars_capped(%L, 5, ''quiz_answer'', ''quiz_answers'', %L, 5)', c, gen_random_uuid())),
      'stranger called internal award_stars_capped';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.award_stars_capped(%L, 5, ''quiz_answer'', ''quiz_answers'', %L, 5)', a, gen_random_uuid())),
      'anon called internal award_stars_capped';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 42: Phase 8 Surprises & Rewards (0030_surprises_rewards_polish.sql)
  -- =========================================================================
  declare
    v_surp_a public.daily_surprises;
    v_surp_a2 public.daily_surprises;
    v_surp_b public.daily_surprises;
    v_stars_a_surp int := 0;
    v_events_a_surp int := 0;
    v_mem jsonb;
    v_sync_1 jsonb;
    v_sync_2 jsonb;
    v_badge_cnt_1 int := 0;
    v_badge_cnt_2 int := 0;
    v_badge_ev_1 int := 0;
    v_badge_ev_2 int := 0;
    v_bd jsonb;
    v_snap jsonb;
    v_theme_b text;
    v_room_keys text[] := array[
      'cozy_rug', 'fairy_lights', 'star_pillow', 'ribbon_collar', 'window_plant',
      'teacup_set', 'flower_crown', 'cloud_mobile', 'tiny_scarf', 'moon_lamp'
    ];
    v_rk text;
    i_off int;
  begin
    -- 42a. daily_surprises: direct writes blocked, open_daily_surprise idempotency, date bounds, safe memory picker
    perform t.login('A');
    assert t.fails(format('insert into public.daily_surprises(day, kind, content) values (%L::date, ''compliment'', ''{}''::jsonb)', d0 + 1)),
      'authenticated must not insert daily_surprises directly';
    assert t.fails(format('delete from public.daily_surprises where day = %L::date', d0)),
      'authenticated must not delete daily_surprises directly';

    assert t.fails(format('select public.open_daily_surprise(%L::date)', d0 + 3)),
      'open_daily_surprise must reject far future date';
    assert t.fails(format('select public.open_daily_surprise(%L::date)', d0 - 3)),
      'open_daily_surprise must reject far past date';

    select * into v_surp_a from public.open_daily_surprise(d0);
    assert v_surp_a.day = d0, 'open_daily_surprise must return row for requested day';
    assert (v_surp_a.content->'opened_by') ? a::text, 'opened_by must include caller A';
    assert t.fails(format('update public.daily_surprises set kind = ''fact'' where id = %L', v_surp_a.id)),
      'authenticated must not update daily_surprises directly';

    -- Second open by A is idempotent (no duplicate opened_by, stars, or feed event)
    select * into v_surp_a2 from public.open_daily_surprise(d0);
    assert jsonb_array_length(v_surp_a2.content->'opened_by') = 1,
      'duplicate open by A must not duplicate opened_by entry';
    perform t.logout();

    select count(*)::int into v_stars_a_surp
      from public.star_ledger
     where user_id = a and reason = 'daily_surprise' and ref_id = v_surp_a.id;
    assert v_stars_a_surp = 1, 'A must receive daily_surprise stars exactly once';

    select count(*)::int into v_events_a_surp
      from public.events_feed
     where type = 'surprise_opened' and actor_id = a and payload->>'surprise_id' = v_surp_a.id::text;
    assert v_events_a_surp = 1, 'surprise_opened event for A must emit exactly once';

    -- B opens the same day: both UUIDs preserved in opened_by, B gets stars once
    perform t.login('B');
    select * into v_surp_b from public.open_daily_surprise(d0);
    perform t.logout();
    assert (v_surp_b.content->'opened_by') ? a::text and (v_surp_b.content->'opened_by') ? b::text,
      'opened_by must preserve both A and B UUIDs';
    assert (select count(*) from public.star_ledger where user_id = b and reason = 'daily_surprise' and ref_id = v_surp_a.id) = 1,
      'B must receive daily_surprise stars once';

    -- Safe memory selection: NEVER leaks drafts, soft-deleted rows, unrevealed wishlist, or locked capsules/letters
    delete from public.notes;
    delete from public.gratitude_items;
    delete from public.timeline_events;
    delete from public.wishlist_items;
    delete from public.bucket_places;
    insert into public.notes(author_id, kind, body, is_draft) values (a, 'wish', 'SECRET_DRAFT_42', true);
    insert into public.notes(author_id, kind, body, is_draft) values (a, 'sweet', 'SECRET_DEL_NOTE_42', false);
    update public.notes set deleted_at = now() where body = 'SECRET_DEL_NOTE_42';
    insert into public.timeline_events(created_by, title, event_date, description) values (a, 'SECRET_DEL_TL_42', d0, 'gone');
    update public.timeline_events set deleted_at = now() where title = 'SECRET_DEL_TL_42';
    insert into public.wishlist_items(owner_id, title, note, revealed) values (a, 'SECRET_WL_42', 'hidden', false);
    insert into public.capsules(author_id, "to", body, unlock_at) values (a, 'b', 'SECRET_CAP_42', now() + interval '30 days');
    insert into public.letters(from_id, to_id, body, deliver_at) values (a, b, 'SECRET_LET_42', now() + interval '30 days');

    v_mem := public.pick_daily_surprise_memory(d0, 'UTC');
    assert v_mem is null, 'pick_daily_surprise_memory must return null when only private/deleted/locked rows exist, got ' || coalesce(v_mem::text, 'null');

    -- Adding a single safe published note returns it cleanly without any SECRET_ content
    insert into public.notes(author_id, kind, body, is_draft) values (a, 'sweet', 'SAFE_NOTE_42 love you', false);
    v_mem := public.pick_daily_surprise_memory(d0, 'UTC');
    assert v_mem is not null and (v_mem->>'body') like '%SAFE_NOTE_42%' and (v_mem::text) not like '%SECRET_%',
      'pick_daily_surprise_memory must pick safe published note only, got ' || coalesce(v_mem::text, 'null');

    -- 42b. badges_earned & sync_rewards(): direct writes blocked, idempotent, preserves all 10 ROOM_ITEMS
    perform t.login('A');
    assert t.fails('insert into public.badges_earned(badge_key) values (''cheater'')'),
      'authenticated must not insert badges_earned directly';
    assert t.fails('delete from public.badges_earned'),
      'authenticated must not delete badges_earned directly';
    assert t.fails('select public.evaluate_room_unlocks()'),
      'authenticated must not call internal evaluate_room_unlocks()';

    v_sync_1 := public.sync_rewards();
    assert jsonb_typeof(v_sync_1->'badges') = 'array' and jsonb_typeof(v_sync_1->'unlocks') = 'array',
      'sync_rewards must return badges and unlocks JSON arrays';
    perform t.logout();

    assert exists (select 1 from public.badges_earned where badge_key = 'first_selfie'),
      'sync_rewards must award first_selfie badge when confirmed selfies exist';
    assert exists (select 1 from public.events_feed where type = 'badge_earned' and payload->>'badge_key' = 'first_selfie'),
      'sync_rewards must emit badge_earned event';

    select count(*)::int into v_badge_cnt_1 from public.badges_earned;
    select count(*)::int into v_badge_ev_1 from public.events_feed where type = 'badge_earned';

    -- Second call is strictly idempotent
    perform t.login('A');
    v_sync_2 := public.sync_rewards();
    perform t.logout();
    select count(*)::int into v_badge_cnt_2 from public.badges_earned;
    select count(*)::int into v_badge_ev_2 from public.events_feed where type = 'badge_earned';
    assert v_badge_cnt_2 = v_badge_cnt_1, 'second sync_rewards must not add duplicate badges';
    assert v_badge_ev_2 = v_badge_ev_1, 'second sync_rewards must not emit duplicate badge_earned events';

    -- Preserve all 10 existing ROOM_ITEMS when thresholds are met (including 14-day streak for teacup_set & 120d/10000 stars for moon_lamp)
    update public.app_settings set start_date = d0 - 125;
    for i_off in 0..13 loop
      dd := d0 - i_off;
      if exists (select 1 from public.selfies where author_id = a and day = dd) then
        update public.selfies set status = 'confirmed', confirmed_by = b, confirmed_at = now() where author_id = a and day = dd;
      else
        insert into public.selfies(author_id, day, storage_path) values (a, d0 + 1, a || '/seed42.jpg') returning id into sid;
        update public.selfies set day = dd, status = 'confirmed', confirmed_by = b, confirmed_at = now() where id = sid;
      end if;
      if exists (select 1 from public.selfies where author_id = b and day = dd) then
        update public.selfies set status = 'confirmed', confirmed_by = a, confirmed_at = now() where author_id = b and day = dd;
      else
        insert into public.selfies(author_id, day, storage_path) values (b, d0 + 1, b || '/seed42.jpg') returning id into sid;
        update public.selfies set day = dd, status = 'confirmed', confirmed_by = a, confirmed_at = now() where id = sid;
      end if;
    end loop;
    insert into public.star_ledger(user_id, amount, reason, ref_table, ref_id)
      values (a, 10000, 'rls_test_bonus', 'manual', gen_random_uuid());
    update public.pet_state set level = 10, xp = 2250;
    perform t.login('A');
    perform public.sync_rewards();
    perform t.logout();
    foreach v_rk in array v_room_keys loop
      assert exists (select 1 from public.room_unlocks where item_key = v_rk),
        'existing ROOM_ITEMS key missing after sync_rewards: ' || v_rk;
    end loop;
    assert exists (select 1 from public.room_unlocks where item_key = 'love_note_1'),
      'Phase 8 love_note_1 should unlock once thresholds met';
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_mint'),
      'Phase 8 theme_mint should unlock once thresholds met';

    -- 42c. get_star_breakdown(): accurate totals, byReason, recent <= 30
    perform t.login('A');
    v_bd := public.get_star_breakdown();
    assert (v_bd->>'total')::bigint = public.star_total(),
      'get_star_breakdown total must match star_total()';
    assert (v_bd->>'total')::bigint = (v_bd->>'myTotal')::bigint + (v_bd->>'otherTotal')::bigint,
      'total must equal myTotal + otherTotal';
    assert (v_bd->>'todayEarned')::bigint > 0, 'todayEarned must be > 0';
    assert exists (
      select 1 from jsonb_array_elements(v_bd->'byReason') el
       where el->>'reason' = 'daily_surprise'
    ), 'byReason must include daily_surprise';
    assert jsonb_array_length(v_bd->'recent') <= 30, 'recent ledger entries must cap at 30';
    perform t.logout();

    -- 42d. profiles.accent_theme: valid theme on own row only; invalid rejected
    perform t.login('A');
    assert t.fails(format('update public.profiles set accent_theme = ''neon_green'' where id = %L', a)),
      'invalid accent_theme must be rejected';
    update public.profiles set accent_theme = 'lavender' where id = a;
    assert (select accent_theme from public.profiles where id = a) = 'lavender',
      'valid accent_theme update on own row must succeed';
    update public.profiles set accent_theme = 'sky' where id = b;
    perform t.logout();
    select accent_theme into v_theme_b from public.profiles where id = b;
    assert v_theme_b = 'blush', 'A must not be able to update B accent_theme, got ' || coalesce(v_theme_b, 'null');

    -- 42e. get_corner_snapshot(): includes Phase 8 keys alongside all existing keys (no puzzlesUnsolved)
    perform t.login('A');
    v_snap := public.get_corner_snapshot(d0);
    perform t.logout();
    assert v_snap ? 'badgesCount' and v_snap ? 'unlockablesCount'
       and v_snap ? 'dailySurpriseOpenedByMe' and v_snap ? 'unreadSurprise',
      'get_corner_snapshot missing Phase 8 keys';
    assert (v_snap->>'dailySurpriseOpenedByMe')::boolean = true,
      'dailySurpriseOpenedByMe should be true after A opened surprise';
    assert (v_snap->>'unreadSurprise')::boolean = false,
      'unreadSurprise should be false after A opened surprise';
    assert v_snap ? 'moods' and v_snap ? 'quizWaiting' and v_snap ? 'wishlistFulfillPending',
      'get_corner_snapshot must preserve existing keys';
    assert not (v_snap ? 'puzzlesUnsolved'),
      'get_corner_snapshot must still exclude puzzlesUnsolved';

    -- 42f. Privileges: A blocked from internal helper; stranger C & anon blocked from all Phase 8 RPCs
    perform t.login('A');
    assert t.fails(format('select public.pick_daily_surprise_memory(%L::date, ''UTC'')', d0)),
      'authenticated must not call internal pick_daily_surprise_memory';
    perform t.logout();

    perform t.login('C');
    assert t.fails('select public.get_star_breakdown()'), 'stranger called get_star_breakdown';
    assert t.fails(format('select public.open_daily_surprise(%L::date)', d0)), 'stranger called open_daily_surprise';
    assert t.fails('select public.sync_rewards()'), 'stranger called sync_rewards';
    assert t.fails(format('select public.snapshot_surprises(%L, %L::date, now())', a, d0)), 'stranger called snapshot_surprises';
    assert t.fails(format('select public.pick_daily_surprise_memory(%L::date, ''UTC'')', d0)), 'stranger called pick_daily_surprise_memory';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails('select public.get_star_breakdown()'), 'anon called get_star_breakdown';
    assert t.fails(format('select public.open_daily_surprise(%L::date)', d0)), 'anon called open_daily_surprise';
    assert t.fails('select public.sync_rewards()'), 'anon called sync_rewards';
    assert t.fails(format('select public.snapshot_surprises(%L, %L::date, now())', a, d0)), 'anon called snapshot_surprises';
    assert t.fails(format('select public.pick_daily_surprise_memory(%L::date, ''UTC'')', d0)), 'anon called pick_daily_surprise_memory';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 43: Phase 8 polish — pet voice, full themes & avatar photos (0031)
  -- =========================================================================
  declare
    v_av_path text;
    v_junie_surp public.daily_surprises;
  begin
    -- 43a. Updated theme check (accepts buttercup & berry_milk; rejects removed peach & sky)
    perform t.login('A');
    assert t.fails(format('update public.profiles set accent_theme = ''peach'' where id = %L', a)),
      'removed peach theme must be rejected';
    assert t.fails(format('update public.profiles set accent_theme = ''sky'' where id = %L', a)),
      'removed sky theme must be rejected';
    update public.profiles set accent_theme = 'buttercup' where id = a;
    update public.profiles set accent_theme = 'berry_milk' where id = a;
    assert (select accent_theme from public.profiles where id = a) = 'berry_milk',
      'valid berry_milk theme update must succeed';
    update public.profiles set accent_theme = 'lavender' where id = a;

    -- 43b. Avatar storage path length check & RLS (memories/avatars/<uid>/*)
    v_av_path := 'avatars/' || a || '/00000000-0000-0000-0000-000000000001.webp';
    assert t.fails(format('insert into storage.objects(bucket_id, name, owner_id) values (''memories'', %L, %L)', 'avatars/' || b || '/hijack.webp', a)),
      'A uploaded avatar into B folder';
    insert into storage.objects(bucket_id, name, owner_id) values ('memories', v_av_path, a);
    update public.profiles set avatar = v_av_path where id = a;
    assert (select avatar from public.profiles where id = a) = v_av_path,
      'A avatar path must save cleanly';
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from storage.objects where bucket_id = ''memories'' and name = %L', v_av_path)) = 1,
      'B could not open A referenced avatar photo';
    delete from storage.objects where bucket_id = 'memories' and name = v_av_path;
    assert exists (select 1 from storage.objects where bucket_id = 'memories' and name = v_av_path),
      'B deleted A avatar photo';
    perform t.logout();

    perform t.login('A');
    delete from storage.objects where bucket_id = 'memories' and name = v_av_path;
    assert not exists (select 1 from storage.objects where bucket_id = 'memories' and name = v_av_path),
      'A could not remove own avatar photo';
    update public.profiles set avatar = null where id = a;
    perform t.logout();

    -- 43c. Pet-voiced open_daily_surprise uses live pet name (e.g. Junie)
    update public.app_settings set pet_name = 'Junie';
    delete from public.notes;
    delete from public.timeline_events;
    delete from public.wishlist_items;
    delete from public.bucket_places;
    delete from public.daily_surprises where day = d0 + 1;
    perform t.login('A');
    select * into v_junie_surp from public.open_daily_surprise(d0 + 1);
    assert (v_junie_surp.content::text) like '%Junie%',
      'fresh daily surprise must speak in live pet name voice (Junie), got ' || coalesce(v_junie_surp.content::text, 'null');
    assert t.fails('select public.evaluate_room_unlocks()'),
      'evaluate_room_unlocks must remain revoked from authenticated';
    perform t.logout();

    -- 43d. evaluate_room_unlocks unlocks locked theme keys (berry_milk is now default, not stored in room_unlocks)
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_lavender'), 'theme_lavender missing';
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_mint'), 'theme_mint missing';
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_buttercup'), 'theme_buttercup missing';
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_cotton_candy'), 'theme_cotton_candy missing';
    assert not exists (select 1 from public.room_unlocks where item_key = 'theme_berry_milk'), 'theme_berry_milk must not be stored (default theme)';
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_rose_gold'), 'theme_rose_gold missing';
  end;

  -- =========================================================================
  -- Section 44: Progressive unlocks, Cotton Candy & Pawprint Cozy (0032)
  -- =========================================================================
  declare
    v_locked_check text;
    v_should_stay_locked text[] := array[
      'window_plant', 'teacup_set', 'flower_crown', 'cloud_mobile', 'tiny_scarf', 'moon_lamp',
      'theme_lavender', 'theme_mint', 'theme_cotton_candy', 'theme_pet_paws', 'theme_rose_gold',
      'love_note_2', 'love_note_3', 'love_note_4'
    ];
  begin
    -- 44a. profiles.accent_theme accepts cotton_candy; rejects invalid_theme
    perform t.login('A');
    assert t.fails(format('update public.profiles set accent_theme = ''invalid_theme'' where id = %L', a)),
      'invalid_theme must be rejected';
    update public.profiles set accent_theme = 'cotton_candy' where id = a;
    perform t.logout();

    -- 44b. theme_pet_paws stays strictly LOCKED at pet level 14 even with 10,000+ stars and 125+ days
    delete from public.room_unlocks where item_key = 'theme_pet_paws';
    update public.pet_state set level = 14, xp = 3250;
    perform t.login('A');
    perform public.sync_rewards();
    assert t.fails(format('update public.profiles set accent_theme = ''pet_paws'' where id = %L', a)),
      'pet_paws theme must not be selectable while locked';
    perform t.logout();
    assert not exists (select 1 from public.room_unlocks where item_key = 'theme_pet_paws'),
      'theme_pet_paws must remain locked at pet level 14';

    -- 44c. theme_pet_paws UNLOCKS at pet level 15 and becomes selectable
    update public.pet_state set level = 15, xp = 3500;
    perform t.login('A');
    perform public.sync_rewards();
    update public.profiles set accent_theme = 'pet_paws' where id = a;
    assert (select accent_theme from public.profiles where id = a) = 'pet_paws',
      'valid pet_paws theme update must succeed once unlocked';
    perform t.logout();
    assert exists (select 1 from public.room_unlocks where item_key = 'theme_pet_paws'),
      'theme_pet_paws must unlock at pet level 15';

    -- 44d. Early-game progression keeps mid/late items locked
    delete from public.room_unlocks;
    delete from public.star_ledger;
    delete from public.selfies;
    update public.pet_state set level = 1, xp = 50;
    update public.app_settings set start_date = d0;
    insert into public.selfies(author_id, day, storage_path) values (a, d0, a || '/early44.jpg') returning id into sid;
    update public.selfies set status = 'confirmed', confirmed_by = b, confirmed_at = now() where id = sid;
    insert into public.star_ledger(user_id, amount, reason, ref_table, ref_id)
      values (a, 50, 'early_bonus_44', 'manual', gen_random_uuid());
    perform t.login('A');
    perform public.sync_rewards();
    perform t.logout();
    assert exists (select 1 from public.room_unlocks where item_key = 'cozy_rug'),
      'cozy_rug should unlock on first confirmed selfie';
    foreach v_locked_check in array v_should_stay_locked loop
      assert not exists (select 1 from public.room_unlocks where item_key = v_locked_check),
        'mid/late item unlocked too early: ' || v_locked_check;
    end loop;

    -- 44e. Privileges: award_stars & evaluate_room_unlocks stay revoked from authenticated, stranger C, and anon
    perform t.login('A');
    assert t.fails(format('select public.award_stars(%L, 100, ''hack'', ''manual'', %L)', a, gen_random_uuid())),
      'authenticated must not call award_stars';
    assert t.fails('select public.evaluate_room_unlocks()'),
      'authenticated must not call evaluate_room_unlocks';
    perform t.logout();

    perform t.login('C');
    assert t.fails(format('select public.award_stars(%L, 100, ''hack'', ''manual'', %L)', c, gen_random_uuid())),
      'stranger must not call award_stars';
    assert t.fails('select public.evaluate_room_unlocks()'),
      'stranger must not call evaluate_room_unlocks';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.award_stars(%L, 100, ''hack'', ''manual'', %L)', a, gen_random_uuid())),
      'anon must not call award_stars';
    assert t.fails('select public.evaluate_room_unlocks()'),
      'anon must not call evaluate_room_unlocks';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 45: Phase 8 Audit Hardening (0033_phase8_audit_hardening.sql)
  -- =========================================================================
  declare
    v_mem45 jsonb;
    v_orig_tz text;
    i_cap int;
  begin
    -- 45a. Server-side locked theme enforcement: default themes allowed, locked rejected, unlocked allowed
    delete from public.room_unlocks where item_key in ('theme_lavender', 'theme_pet_paws');
    perform t.login('A');
    update public.profiles set accent_theme = 'blush' where id = a;
    update public.profiles set accent_theme = 'berry_milk' where id = a;
    assert t.fails(format('update public.profiles set accent_theme = ''lavender'' where id = %L', a)),
      'authenticated must not switch to locked lavender theme';
    assert t.fails(format('update public.profiles set accent_theme = ''pet_paws'' where id = %L', a)),
      'authenticated must not switch to locked pet_paws theme';
    perform t.logout();

    insert into public.room_unlocks(item_key) values ('theme_lavender') on conflict do nothing;
    perform t.login('A');
    update public.profiles set accent_theme = 'lavender' where id = a;
    assert (select accent_theme from public.profiles where id = a) = 'lavender',
      'unlocked lavender theme must be selectable';
    perform t.logout();

    -- 45b. Daily Surprise memory picker: strictly excludes wish notes, includes gratitude_items
    delete from public.notes;
    delete from public.gratitude_items;
    delete from public.timeline_events;
    delete from public.wishlist_items;
    delete from public.bucket_places;
    insert into public.notes(author_id, kind, body, tag, is_draft)
      values (a, 'wish', 'OPEN_WISH_45 should never appear', 'tiny', false);
    v_mem45 := public.pick_daily_surprise_memory(d0, 'UTC');
    assert v_mem45 is null,
      'pick_daily_surprise_memory must never surface wish notes, got ' || coalesce(v_mem45::text, 'null');

    insert into public.gratitude_items(author_id, body, kind)
      values (a, 'GRAT_HEART_45 so grateful for you', 'gratitude');
    v_mem45 := public.pick_daily_surprise_memory(d0, 'UTC');
    assert v_mem45 is not null and (v_mem45->>'source') = 'gratitude' and (v_mem45->>'body') like '%GRAT_HEART_45%',
      'pick_daily_surprise_memory must include gratitude_items cleanly, got ' || coalesce(v_mem45::text, 'null');

    -- 45c. Sealed capsule timing-hint privacy in sync_rewards() (+ profiles_timezone_len still blocks blank tz)
    assert t.fails(format('update public.profiles set timezone = ''   '' where id = %L', a)),
      'blank timezone must be rejected by profiles_timezone_len';
    delete from public.badges_earned where badge_key = 'capsule_dreamer';
    delete from public.capsules;
    for i_cap in 1..5 loop
      insert into public.capsules(author_id, "to", body, unlock_at)
        values (b, 'a', 'SECRET_FUTURE_45_' || i_cap, now() + interval '10 days');
    end loop;

    perform t.login('A');
    perform public.sync_rewards();
    perform t.logout();
    assert not exists (select 1 from public.badges_earned where badge_key = 'capsule_dreamer'),
      'partner sealed future capsules must not unlock capsule_dreamer early for A';

    -- Unlock the 5 capsules -> capsule_dreamer awards cleanly
    update public.capsules set unlock_at = now() - interval '1 minute' where author_id = b;
    perform t.login('A');
    perform public.sync_rewards();
    perform t.logout();
    assert exists (select 1 from public.badges_earned where badge_key = 'capsule_dreamer'),
      '5 unlocked capsules must award capsule_dreamer';

    -- 45d. Privilege hygiene: profiles_accent_theme_guard revoked from authenticated, C, and anon
    perform t.login('A');
    assert t.fails('select public.profiles_accent_theme_guard()'),
      'authenticated must not call profiles_accent_theme_guard';
    perform t.logout();
    perform t.login('C');
    assert t.fails('select public.profiles_accent_theme_guard()'),
      'stranger must not call profiles_accent_theme_guard';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails('select public.profiles_accent_theme_guard()'),
      'anon must not call profiles_accent_theme_guard';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 46: Stage 1 Full Audit Hardening (0034_audit_hardening.sql)
  -- =========================================================================
  declare
    v_g46 public.goals%rowtype;
    v_g46_id uuid;
    v_req1 uuid := gen_random_uuid();
    v_req2 uuid := gen_random_uuid();
    v_past_note uuid;
    v_draft46 uuid;
    v_q46_ans uuid;
    v_q46_empty uuid;
    v_p46_ans uuid;
    v_p46_empty uuid;
    v_g46_bloom uuid;
    v_g46_active uuid;
  begin
    -- 46a. Idempotent water_goal(p_goal_id, p_request_id) + 1-arg compatibility + internal table blocked
    perform t.login('A');
    insert into public.goals(title, target) values ('Water idempotency goal', 5) returning id into v_g46_id;
    select * into v_g46 from public.water_goal(v_g46_id);
    assert v_g46.progress = 1, '1-arg water_goal must still work';
    perform t.logout();
    update public.goals set last_watered_a = now() - interval '61 minutes' where id = v_g46_id;
    perform t.login('A');
    select * into v_g46 from public.water_goal(v_g46_id, v_req1);
    assert v_g46.progress = 2, 'first call with request_id must increment';
    select * into v_g46 from public.water_goal(v_g46_id, v_req1);
    assert v_g46.progress = 2, 'repeat call with same request_id must be a no-op';
    perform t.logout();
    update public.goals set last_watered_a = now() - interval '61 minutes' where id = v_g46_id;
    perform t.login('A');
    select * into v_g46 from public.water_goal(v_g46_id, v_req2);
    assert v_g46.progress = 3, 'call with new request_id must increment';
    assert t.fails('select count(*) from public.goal_water_requests'),
      'authenticated must not read internal goal_water_requests';
    assert t.fails(format('insert into public.goal_water_requests(request_id, goal_id, user_id) values (%L, %L, %L)', gen_random_uuid(), v_g46_id, a)),
      'authenticated must not insert into internal goal_water_requests';
    perform t.logout();

    perform t.login('C');
    assert t.fails(format('select public.water_goal(%L, %L)', v_g46_id, gen_random_uuid())),
      'stranger must not call water_goal';
    assert t.fails('select count(*) from public.goal_water_requests'),
      'stranger must not read goal_water_requests';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.water_goal(%L, %L)', v_g46_id, gen_random_uuid())),
      'anon must not call water_goal';
    perform t.logout();

    -- 46b. notes_guard(): future created_at rejected, past queued allowed, UPDATE change rejected, draft publish works
    perform t.login('A');
    assert t.fails(format('insert into public.notes(author_id, kind, body, created_at) values (%L, ''sweet'', ''FUTURE_46'', now() + interval ''1 hour'')', a)),
      'future note created_at must be rejected';
    insert into public.notes(author_id, kind, body, created_at)
      values (a, 'sweet', 'QUEUED_PAST_46', now() - interval '3 hours')
      returning id into v_past_note;
    assert (select created_at < now() - interval '2 hours' from public.notes where id = v_past_note),
      'queued offline note must keep its past written timestamp';
    assert t.fails(format('update public.notes set created_at = now() - interval ''1 minute'' where id = %L', v_past_note)),
      'authenticated UPDATE changing note created_at must be rejected';
    insert into public.notes(author_id, kind, body, tag, is_draft, created_at)
      values (a, 'wish', 'DRAFT_46', 'tiny', true, now() - interval '2 days')
      returning id into v_draft46;
    update public.notes set is_draft = false where id = v_draft46;
    assert (select is_draft = false and created_at > now() - interval '1 minute' from public.notes where id = v_draft46),
      'publishing a draft must still reset created_at to now()';
    perform t.logout();

    -- 46c. C5 delete guards: bloomed goals, partner-answered quiz questions, partner-chosen This or That pairs
    perform t.login('A');
    insert into public.goals(title, target) values ('Active deletable goal 46', 2) returning id into v_g46_active;
    insert into public.goals(title, target) values ('Bloomed forever goal 46', 1) returning id into v_g46_bloom;
    perform public.water_goal(v_g46_bloom, gen_random_uuid());
    assert t.fails(format('delete from public.goals where id = %L', v_g46_bloom)),
      'bloomed goal must not be deletable by creator';
    delete from public.goals where id = v_g46_active;

    insert into public.quiz_questions(text, category) values ('Answered by B 46?', 'silly') returning id into v_q46_ans;
    insert into public.quiz_questions(text, category) values ('Empty question 46?', 'silly') returning id into v_q46_empty;
    insert into public.this_or_that_pairs(option_a, option_b) values ('Tea 46', 'Coffee 46') returning id into v_p46_ans;
    insert into public.this_or_that_pairs(option_a, option_b) values ('Cat 46', 'Dog 46') returning id into v_p46_empty;
    perform t.logout();

    -- Partner B answers BEFORE A has answered (hidden under RLS!)
    perform t.login('B');
    insert into public.quiz_answers(question_id, about_id, answer) values (v_q46_ans, b, 'Hidden answer');
    insert into public.this_or_that_choices(pair_id, choice) values (v_p46_ans, 'a');
    perform t.logout();

    -- A must NOT be able to delete partner-answered question/pair even though B's row is hidden under RLS
    perform t.login('A');
    assert t.fails(format('delete from public.quiz_questions where id = %L', v_q46_ans)),
      'question answered by B must not be deletable by A';
    assert t.fails(format('delete from public.this_or_that_pairs where id = %L', v_p46_ans)),
      'pair chosen by B must not be deletable by A';
    -- Unanswered ones CAN still be deleted by A
    delete from public.quiz_questions where id = v_q46_empty;
    delete from public.this_or_that_pairs where id = v_p46_empty;
    perform t.logout();

    -- Internal guard functions must be revoked from authenticated, stranger C, and anon
    perform t.login('A');
    assert t.fails('select public.goals_delete_guard()'), 'authenticated called goals_delete_guard';
    assert t.fails('select public.quiz_questions_delete_guard()'), 'authenticated called quiz_questions_delete_guard';
    assert t.fails('select public.this_or_that_pairs_delete_guard()'), 'authenticated called this_or_that_pairs_delete_guard';
    assert t.fails('select public.sync_daily_surprise_memory_source()'), 'authenticated called sync_daily_surprise_memory_source';
    assert t.fails('select public.wishlist_revealed_at_guard()'), 'authenticated called wishlist_revealed_at_guard';
    assert t.fails('select public.profiles_timezone_guard()'), 'authenticated called profiles_timezone_guard';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 46d-46h: Stage 2 Full Audit Hardening (S2, S11, S18/S10, M3, M8)
  -- =========================================================================
  declare
    v_mem_note_id uuid;
    v_mem_grat_id uuid;
    v_surp_day date := d0 + 1;
    v_surp_row public.daily_surprises%rowtype;
    v_snap46 jsonb;
    v_new_note uuid;
    v_new_prom uuid;
    v_new_wl uuid;
    v_streak_json jsonb;
    v_orig_tz_a text;
    v_d_base date := '2026-06-01'::date; -- Monday
    v_k int;
  begin
    -- 46d (S2): Deleted memory scrubbed from daily_surprises; undo restores original text
    insert into public.notes(author_id, kind, body, is_draft)
      values (a, 'sweet', 'SUNSHINE_MEMORY_46D warm smile', false)
      returning id into v_mem_note_id;
    insert into public.gratitude_items(author_id, body, kind)
      values (a, 'GRAT_MEMORY_46D coffee together', 'gratitude')
      returning id into v_mem_grat_id;

    delete from public.daily_surprises where day = v_surp_day;
    insert into public.daily_surprises(day, kind, content)
      values (
        v_surp_day,
        'memory',
        jsonb_build_object(
          'title', 'A sweet note from us',
          'body', 'SUNSHINE_MEMORY_46D warm smile',
          'emoji', '💗',
          'source', 'note',
          'source_table', 'notes',
          'source_id', v_mem_note_id::text,
          'source_date', d0::text,
          'opened_by', jsonb_build_array(a::text)
        )
      );

    -- Soft-delete scrubs text while keeping opened_by
    update public.notes set deleted_at = now() where id = v_mem_note_id;
    select * into v_surp_row from public.daily_surprises where day = v_surp_day;
    assert (v_surp_row.content::text) not like '%SUNSHINE_MEMORY_46D%',
      'soft-deleted note text must be scrubbed from daily_surprises';
    assert (v_surp_row.content->>'removed')::boolean = true,
      'scrubbed surprise must mark removed=true';
    assert (v_surp_row.content->'opened_by') ? a::text,
      'scrubbed surprise must preserve opened_by';

    -- Undo restores original text
    update public.notes set deleted_at = null where id = v_mem_note_id;
    select * into v_surp_row from public.daily_surprises where day = v_surp_day;
    assert (v_surp_row.content->>'body') like '%SUNSHINE_MEMORY_46D%',
      'restoring soft-deleted note must restore daily_surprises text';
    assert not (v_surp_row.content ? 'removed'),
      'restored surprise must clear removed flag';

    -- Hard-delete of gratitude_items permanently scrubs
    update public.daily_surprises
       set content = jsonb_build_object(
         'title', 'A heart from our gratitude jar',
         'body', 'GRAT_MEMORY_46D coffee together',
         'emoji', '💛',
         'source', 'gratitude',
         'source_table', 'gratitude_items',
         'source_id', v_mem_grat_id::text,
         'source_date', d0::text
       )
     where day = v_surp_day;
    delete from public.gratitude_items where id = v_mem_grat_id;
    select * into v_surp_row from public.daily_surprises where day = v_surp_day;
    assert (v_surp_row.content::text) not like '%GRAT_MEMORY_46D%',
      'hard-deleted gratitude item text must be scrubbed from daily_surprises';

    -- pick_daily_surprise_memory includes source_table + source_id
    delete from public.notes where id <> v_mem_note_id;
    delete from public.gratitude_items;
    delete from public.timeline_events;
    delete from public.wishlist_items;
    delete from public.bucket_places;
    assert (public.pick_daily_surprise_memory(d0, 'UTC')->>'source_table') = 'notes'
       and (public.pick_daily_surprise_memory(d0, 'UTC')->>'source_id') = v_mem_note_id::text,
      'pick_daily_surprise_memory must include source_table and source_id';

    -- 46e (S11): quiet_push_queue strictly internal (blocked for authenticated, C, anon)
    perform t.login('A');
    assert t.fails('select count(*) from public.quiet_push_queue'),
      'authenticated must not read quiet_push_queue';
    assert t.fails(format('insert into public.quiet_push_queue(recipient_id, notif_type) values (%L, ''feelings'')', b)),
      'authenticated must not insert quiet_push_queue';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails('select count(*) from public.quiet_push_queue'),
      'anon must not read quiet_push_queue';
    perform t.logout();

    -- 46f (S18 + S10): module_seen owner-only RLS + unread counts + latestPartnerNoteAt
    insert into public.notes(author_id, kind, body, created_at)
      values (b, 'sweet', 'UNREAD_NOTE_46F', now() - interval '2 minutes')
      returning id into v_new_note;
    insert into public.promises(from_id, to_id, title, created_at)
      values (b, a, 'UNREAD_PROMISE_46F', now() - interval '2 minutes')
      returning id into v_new_prom;
    insert into public.wishlist_items(owner_id, title, revealed, got_it, created_at)
      values (b, 'UNREAD_WISH_46F', false, false, now() - interval '5 days')
      returning id into v_new_wl;
    update public.wishlist_items set revealed = true where id = v_new_wl;
    assert (select revealed_at > now() - interval '1 minute' from public.wishlist_items where id = v_new_wl),
      'revealing wishlist item must stamp revealed_at';

    perform t.login('A');
    assert t.fails(format('insert into public.module_seen(user_id, module_key) values (%L, ''daily_notes'')', b)),
      'A must not insert module_seen for B';
    insert into public.module_seen(user_id, module_key, seen_at)
      values (a, 'daily_notes', now() - interval '10 minutes'),
             (a, 'promises', now() - interval '10 minutes'),
             (a, 'wishlist', now() - interval '10 minutes')
      on conflict (user_id, module_key) do update set seen_at = excluded.seen_at;

    v_snap46 := public.get_corner_snapshot(d0);
    assert (v_snap46->>'recentNotes')::int >= 1, 'unread note should be counted';
    assert jsonb_array_length(v_snap46->'promises') >= 1, 'unread promise should be counted';
    assert (v_snap46->>'revealedWishlistForMe')::int >= 1, 'unread revealed wish should be counted';
    assert v_snap46 ? 'latestPartnerNoteAt' and (v_snap46->>'latestPartnerNoteAt') is not null,
      'get_corner_snapshot must return latestPartnerNoteAt';

    -- Mark seen now -> unread counts drop to 0
    update public.module_seen set seen_at = now() + interval '1 second' where user_id = a;
    v_snap46 := public.get_corner_snapshot(d0);
    assert (v_snap46->>'recentNotes')::int = 0, 'seen notes count must drop to 0';
    assert jsonb_array_length(v_snap46->'promises') = 0, 'seen promises count must drop to 0';
    assert (v_snap46->>'revealedWishlistForMe')::int = 0, 'seen wishlist count must drop to 0';
    perform t.logout();

    perform t.login('B');
    assert t.n('select count(*) from public.module_seen') = 0,
      'B must not see A module_seen rows';
    perform t.logout();

    perform t.login('C');
    assert t.n('select count(*) from public.module_seen') = 0,
      'stranger must not read any module_seen rows';
    assert t.fails(format('insert into public.module_seen(user_id, module_key) values (%L, ''daily_notes'')', c)),
      'stranger must not insert into module_seen';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails('select count(*) from public.module_seen'),
      'anon must not read module_seen';
    perform t.logout();

    -- 46g (M3): profiles.timezone IANA validation
    select timezone into v_orig_tz_a from public.profiles where id = a;
    perform t.login('A');
    assert t.fails(format('update public.profiles set timezone = ''Mars/Olympus'' where id = %L', a)),
      'invalid IANA timezone must be rejected';
    update public.profiles set timezone = 'Asia/Karachi' where id = a;
    assert (select timezone from public.profiles where id = a) = 'Asia/Karachi',
      'valid IANA timezone must be accepted';
    update public.profiles set timezone = v_orig_tz_a where id = a;
    perform t.logout();

    -- 46h (M8): O(n) show_up_streak_summary() edge cases
    -- Case 1: empty
    delete from public.selfies;
    perform t.login('A');
    v_streak_json := public.show_up_streak_summary();
    perform t.logout();
    assert (v_streak_json->>'best')::int = 0 and (v_streak_json->>'current')::int = 0,
      'empty history must give best=0 current=0';

    -- Case 2: Mon, Wed, Fri (same ISO week -> two gaps in same week -> best=2, NOT 3!)
    for v_k in 0..4 loop
      if v_k in (0, 2, 4) then
        insert into public.selfies(author_id, day, storage_path) values (a, d0 + 1, a || '/m8a.jpg') returning id into sid;
        update public.selfies set day = v_d_base + v_k, status = 'confirmed', confirmed_by = b, confirmed_at = now() where id = sid;
        insert into public.selfies(author_id, day, storage_path) values (b, d0 + 1, b || '/m8b.jpg') returning id into sid;
        update public.selfies set day = v_d_base + v_k, status = 'confirmed', confirmed_by = a, confirmed_at = now() where id = sid;
      end if;
    end loop;
    perform t.login('A');
    v_streak_json := public.show_up_streak_summary();
    perform t.logout();
    assert (v_streak_json->>'best')::int = 2,
      'Mon+Wed+Fri in same week must give best=2, got ' || (v_streak_json->>'best');

    -- Case 3: Sat (W1), [Sun x, Mon x], Tue (W2), Wed (W2) -> Sun->Mon straddles ISO weeks -> best=3
    delete from public.selfies;
    foreach v_k in array array[5, 8, 9] loop -- 2026-06-06 (Sat), 06-09 (Tue), 06-10 (Wed)
      insert into public.selfies(author_id, day, storage_path) values (a, d0 + 1, a || '/m8c.jpg') returning id into sid;
      update public.selfies set day = v_d_base + v_k, status = 'confirmed', confirmed_by = b, confirmed_at = now() where id = sid;
      insert into public.selfies(author_id, day, storage_path) values (b, d0 + 1, b || '/m8d.jpg') returning id into sid;
      update public.selfies set day = v_d_base + v_k, status = 'confirmed', confirmed_by = a, confirmed_at = now() where id = sid;
    end loop;
    perform t.login('A');
    v_streak_json := public.show_up_streak_summary();
    perform t.logout();
    assert (v_streak_json->>'best')::int = 3,
      'Sat+Tue+Wed across ISO week boundary must give best=3, got ' || (v_streak_json->>'best');

    -- Case 4: Fri (W1), Sun (W1), Tue (W2), Wed (W2) -> 1 grace in W1 + 1 grace in W2 -> best=4
    delete from public.selfies;
    foreach v_k in array array[4, 6, 8, 9] loop -- Fri, Sun, Tue, Wed
      insert into public.selfies(author_id, day, storage_path) values (a, d0 + 1, a || '/m8e.jpg') returning id into sid;
      update public.selfies set day = v_d_base + v_k, status = 'confirmed', confirmed_by = b, confirmed_at = now() where id = sid;
      insert into public.selfies(author_id, day, storage_path) values (b, d0 + 1, b || '/m8f.jpg') returning id into sid;
      update public.selfies set day = v_d_base + v_k, status = 'confirmed', confirmed_by = a, confirmed_at = now() where id = sid;
    end loop;
    perform t.login('A');
    v_streak_json := public.show_up_streak_summary();
    perform t.logout();
    assert (v_streak_json->>'best')::int = 4,
      'Fri+Sun+Tue+Wed across two ISO weeks must give best=4, got ' || (v_streak_json->>'best');
  end;

  -- =========================================================================
  -- Section 47: Stage 4 Romantic Upgrades (0035_romantic_upgrades.sql)
  -- =========================================================================
  declare
    v_fn_arr jsonb;
    v_tuck_a1 public.goodnight_tucks%rowtype;
    v_tuck_a2 public.goodnight_tucks%rowtype;
    v_tuck_b public.goodnight_tucks%rowtype;
    v_snap47 jsonb;
    v_dare_id uuid;
    v_fact_id uuid;
    v_dare_res public.daily_surprises%rowtype;
    v_recap jsonb;
    v_tl_a public.timeline_events%rowtype;
    v_tl_b public.timeline_events%rowtype;
    v_let_null uuid;
    v_let_init uuid;
    v_fm_start date := d0 - 35;
  begin
    -- 47a (R1): anniversary_first_notes() returns first surviving non-draft sweet note per member
    delete from public.notes;
    insert into public.notes(author_id, kind, body, is_draft, created_at)
      values (a, 'sweet', 'SECRET_DELETED_47A', false, now() - interval '10 days');
    update public.notes set deleted_at = now() where body = 'SECRET_DELETED_47A';
    insert into public.notes(author_id, kind, body, tag, is_draft, created_at)
      values (a, 'wish', 'SECRET_DRAFT_47A', 'tiny', true, now() - interval '9 days');
    insert into public.notes(author_id, kind, body, is_draft, created_at)
      values (a, 'sweet', 'FIRST_A_47A', false, now() - interval '5 days');
    insert into public.notes(author_id, kind, body, is_draft, created_at)
      values (a, 'sweet', 'SECOND_A_47A', false, now() - interval '2 days');
    insert into public.notes(author_id, kind, body, is_draft, created_at)
      values (b, 'sweet', 'FIRST_B_47A', false, now() - interval '4 days');

    perform t.login('A');
    v_fn_arr := public.anniversary_first_notes();
    perform t.logout();
    assert jsonb_array_length(v_fn_arr) = 2, 'anniversary_first_notes must return 1 note per member';
    assert v_fn_arr::text like '%FIRST_A_47A%' and v_fn_arr::text like '%FIRST_B_47A%',
      'anniversary_first_notes must pick earliest surviving sweet note per author';
    assert v_fn_arr::text not like '%SECRET_%' and v_fn_arr::text not like '%SECOND_A_47A%',
      'anniversary_first_notes must exclude drafts, deleted notes, and later notes';

    perform t.login('C');
    assert t.fails('select public.anniversary_first_notes()'), 'stranger called anniversary_first_notes';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails('select public.anniversary_first_notes()'), 'anon called anniversary_first_notes';
    perform t.logout();

    -- 47b (R2): goodnight_tucks direct writes blocked, tuck_partner_in idempotent, snapshot includes it
    perform t.login('A');
    assert t.fails(format('insert into public.goodnight_tucks(night_day, from_id, to_id) values (%L::date, %L, %L)', d0, a, b)),
      'authenticated must not insert goodnight_tucks directly';
    assert t.fails(format('select public.tuck_partner_in(%L::date)', d0 + 5)),
      'tuck_partner_in must reject far future date';
    select * into v_tuck_a1 from public.tuck_partner_in(d0);
    select * into v_tuck_a2 from public.tuck_partner_in(d0);
    assert v_tuck_a1.id = v_tuck_a2.id and v_tuck_a1.from_id = a and v_tuck_a1.to_id = b,
      'repeat tuck_partner_in by A on same night must be idempotent';
    assert t.fails('delete from public.goodnight_tucks'),
      'authenticated must not delete goodnight_tucks directly';
    perform t.logout();

    perform t.login('B');
    select * into v_tuck_b from public.tuck_partner_in(d0);
    v_snap47 := public.get_corner_snapshot(d0);
    perform t.logout();
    assert v_tuck_b.from_id = b and v_tuck_b.to_id = a, 'B tuck must point to A';
    assert v_snap47 ? 'goodnightTucks' and jsonb_array_length(v_snap47->'goodnightTucks') >= 2,
      'get_corner_snapshot must include both goodnightTucks rows';

    perform t.login('C');
    assert t.n('select count(*) from public.goodnight_tucks') = 0, 'stranger must see 0 goodnight_tucks';
    assert t.fails(format('select public.tuck_partner_in(%L::date)', d0)), 'stranger called tuck_partner_in';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails('select count(*) from public.goodnight_tucks'), 'anon read goodnight_tucks';
    assert t.fails(format('select public.tuck_partner_in(%L::date)', d0)), 'anon called tuck_partner_in';
    perform t.logout();

    -- 47c (R5): complete_daily_surprise_dare idempotent & challenge-only
    delete from public.daily_surprises where day in (d0 + 2, d0 + 3);
    insert into public.daily_surprises(day, kind, content)
      values (d0 + 2, 'challenge', jsonb_build_object('title', 'Dare 47C', 'body', 'Blow a kiss', 'emoji', '💌'))
      returning id into v_dare_id;
    insert into public.daily_surprises(day, kind, content)
      values (d0 + 3, 'fact', jsonb_build_object('title', 'Fact 47C', 'body', 'Otters hold hands', 'emoji', '✨'))
      returning id into v_fact_id;

    perform t.login('A');
    assert t.fails(format('select public.complete_daily_surprise_dare(%L)', v_fact_id)),
      'complete_daily_surprise_dare must reject non-challenge surprises';
    select * into v_dare_res from public.complete_daily_surprise_dare(v_dare_id);
    assert jsonb_array_length(v_dare_res.content->'completed_by') = 1 and (v_dare_res.content->'completed_by') ? a::text,
      'A must be added to completed_by';
    select * into v_dare_res from public.complete_daily_surprise_dare(v_dare_id);
    assert jsonb_array_length(v_dare_res.content->'completed_by') = 1,
      'repeat complete_daily_surprise_dare by A must be idempotent';
    perform t.logout();

    perform t.login('B');
    select * into v_dare_res from public.complete_daily_surprise_dare(v_dare_id);
    perform t.logout();
    assert jsonb_array_length(v_dare_res.content->'completed_by') = 2
       and (v_dare_res.content->'completed_by') ? a::text
       and (v_dare_res.content->'completed_by') ? b::text,
      'both A and B must be recorded in completed_by';

    perform t.login('C');
    assert t.fails(format('select public.complete_daily_surprise_dare(%L)', v_dare_id)),
      'stranger called complete_daily_surprise_dare';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.complete_daily_surprise_dare(%L)', v_dare_id)),
      'anon called complete_daily_surprise_dare';
    perform t.logout();

    -- 47d (R8): first_month_recap DB aggregation & single-entry save_first_month_to_timeline
    update public.app_settings set start_date = v_fm_start;
    delete from public.timeline_events where title = 'Our First Month Together';
    delete from public.feelings where created_at >= (v_fm_start::timestamp at time zone 'UTC') and created_at < ((v_fm_start + interval '1 month')::timestamp at time zone 'UTC');
    insert into public.feelings(from_id, to_id, type, created_at)
      values (a, b, 'hug', (v_fm_start + 1)::timestamp at time zone 'UTC'),
             (b, a, 'kiss', (v_fm_start + 2)::timestamp at time zone 'UTC');
    delete from public.moods where day >= v_fm_start and day < (v_fm_start + interval '1 month')::date;
    delete from public.moods where day in (d0, d0 - 1);
    insert into public.moods(author_id, day, orb_color)
      values (a, d0, 'rose'),
             (b, d0, 'rose'),
             (a, d0 - 1, 'sky');
    update public.moods set day = v_fm_start where day = d0 and orb_color = 'rose';
    update public.moods set day = v_fm_start + 1 where day = d0 - 1 and orb_color = 'sky';
    insert into public.notes(author_id, kind, body, is_draft, created_at)
      values (a, 'sweet', 'FIRST_MONTH_SWEET_47D', false, (v_fm_start + 3)::timestamp at time zone 'UTC');

    perform t.login('A');
    v_recap := public.first_month_recap();
    assert (v_recap->>'hugs_count')::int >= 2, 'first_month_recap must count feelings in month 1';
    assert (v_recap->>'top_mood') = 'rose', 'first_month_recap must return top mood color';
    assert (v_recap->'favorite_note'->>'body') = 'FIRST_MONTH_SWEET_47D', 'first_month_recap must pick sweet note';
    assert (v_recap->>'days_showed_up')::int >= 3, 'first_month_recap must count days showed up';
    assert (v_recap->>'best_streak')::int = public.show_up_streak_in_range(v_fm_start, (v_fm_start + interval '1 month')::date - 1),
      'first_month_recap best_streak must match show_up_streak_in_range';
    select * into v_tl_a from public.save_first_month_to_timeline();
    perform t.logout();

    perform t.login('B');
    select * into v_tl_b from public.save_first_month_to_timeline();
    perform t.logout();
    assert v_tl_a.id = v_tl_b.id,
      'save_first_month_to_timeline must create strictly ONE timeline row even if both tap';

    perform t.login('C');
    assert t.fails('select public.first_month_recap()'), 'stranger called first_month_recap';
    assert t.fails('select public.save_first_month_to_timeline()'), 'stranger called save_first_month_to_timeline';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails('select public.first_month_recap()'), 'anon called first_month_recap';
    assert t.fails('select public.save_first_month_to_timeline()'), 'anon called save_first_month_to_timeline';
    perform t.logout();

    -- 47e (R10): letters.seal_initial accepts null, 1-2 chars; rejects empty/3+ chars; preserved on update
    perform t.login('A');
    insert into public.letters(to_id, body, deliver_at)
      values (b, 'Legacy letter no seal', now() - interval '1 minute')
      returning id into v_let_null;
    insert into public.letters(to_id, body, deliver_at, seal_initial)
      values (b, 'Sealed with initial', now() - interval '1 minute', 'A')
      returning id into v_let_init;
    assert t.fails(format('insert into public.letters(to_id, body, deliver_at, seal_initial) values (%L, ''Bad'', now() + interval ''1 hour'', ''ABC'')', b)),
      'seal_initial longer than 2 chars must be rejected';
    insert into public.letters(to_id, body, deliver_at, seal_initial)
      values (b, 'Whitespace seal normalizes to null', now() + interval '1 hour', '   ')
      returning id into v_let_null;
    perform t.logout();

    assert (select seal_initial is null from public.letters where id = v_let_null),
      'whitespace-only seal_initial must normalize to null';
    assert (select seal_initial = 'A' from public.letters where id = v_let_init),
      'sealed letter must keep seal_initial';
  end;

  -- =========================================================================
  -- Section 49: v0.9.1 Cozy Extras (0037_v091_cozy_extras.sql)
  -- =========================================================================
  declare
    v_song_id uuid;
    v_yr int := extract(year from (now() at time zone 'UTC'))::int;
    v_yir jsonb;
    v_yir_tl_a public.timeline_events;
    v_yir_tl_b public.timeline_events;
  begin
    -- 49a. Shared Playlist: strict https://, creator-only edit, either-member delete, blocked for C & anon
    perform t.login('A');
    insert into public.playlist_items(title, artist, url, vibe, note)
      values ('Golden Hour', 'JVKE', 'https://open.spotify.com/track/123abc', 'romantic', 'Makes me think of you 💗')
      returning id into v_song_id;
    assert t.fails(
      'insert into public.playlist_items(title, url) values (''Bad HTTP'', ''http://example.com/song'')'
    ), 'http:// playlist link must be rejected';
    assert t.fails(
      'insert into public.playlist_items(title, url) values (''Bad JS'', ''javascript:alert(1)'')'
    ), 'javascript: playlist link must be rejected';
    assert t.fails(
      'insert into public.playlist_items(title, url) values (''Bad Creds'', ''https://user:pass@example.com/song'')'
    ), 'credentialed playlist link must be rejected';
    assert t.fails(
      'insert into public.playlist_items(title, url, vibe) values (''Bad Vibe'', ''https://example.com/s'', ''metal'')'
    ), 'invalid playlist vibe must be rejected';
    assert t.fails('select public.playlist_items_guard()'),
      'authenticated called playlist_items_guard()';
    update public.playlist_items set artist = 'JVKE (Acoustic)' where id = v_song_id;
    assert (select artist = 'JVKE (Acoustic)' from public.playlist_items where id = v_song_id),
      'creator A must be able to edit own playlist song';
    perform t.logout();

    perform t.login('B');
    assert (select count(*) from public.playlist_items where id = v_song_id) = 1,
      'member B must be able to read shared playlist';
    update public.playlist_items set title = 'Hijacked' where id = v_song_id;
    assert (select title = 'Golden Hour' from public.playlist_items where id = v_song_id),
      'member B must not edit member A playlist song';
    perform t.logout();

    perform t.login('C');
    assert (select count(*) from public.playlist_items) = 0, 'stranger C read playlist_items';
    assert t.fails('insert into public.playlist_items(title, url) values (''Intruder'', ''https://example.com/x'')'),
      'stranger C inserted into playlist_items';
    perform t.logout();

    perform set_config('role', 'anon', true);
    assert t.fails('select 1 from public.playlist_items') or t.n('select count(*) from public.playlist_items') = 0,
      'anon read playlist_items';
    assert t.fails('select public.playlist_items_guard()'), 'anon called playlist_items_guard()';
    perform t.logout();

    -- 49b. year_in_review & save_year_in_review_to_timeline: excludes drafts/deleted/sealed future rows
    delete from public.notes where body in ('YIR_SECRET_DRAFT_49', 'YIR_SECRET_DEL_49', 'YIR_PUBLIC_SWEET_49');
    delete from public.timeline_events where title = 'Our ' || v_yr::text || ' in Review';
    insert into public.notes(author_id, kind, body, is_draft) values (a, 'sweet', 'YIR_SECRET_DRAFT_49', true);
    insert into public.notes(author_id, kind, body, is_draft) values (a, 'sweet', 'YIR_SECRET_DEL_49', false);
    update public.notes set deleted_at = now() where body = 'YIR_SECRET_DEL_49';
    insert into public.notes(author_id, kind, body, is_draft) values (a, 'sweet', 'YIR_PUBLIC_SWEET_49', false);
    insert into public.letters(from_id, to_id, body, deliver_at)
      values (a, b, 'YIR_SEALED_LETTER_49', now() + interval '10 days');
    insert into public.capsules(author_id, "to", body, unlock_at)
      values (a, 'both', 'YIR_SEALED_CAPSULE_49', now() + interval '10 days');

    perform t.login('A');
    v_yir := public.year_in_review(v_yr);
    assert (v_yir->>'year')::int = v_yr, 'year_in_review year mismatch';
    assert (v_yir->>'playlist_songs')::int >= 1, 'year_in_review must count playlist songs';
    assert (v_yir->>'sweet_notes_count')::int >= 1, 'year_in_review must count published sweet notes';
    assert (v_yir::text) not like '%YIR_SECRET_%' and (v_yir::text) not like '%YIR_SEALED_%',
      'year_in_review must never leak drafts, deleted notes, or sealed items';
    assert t.fails('select public.year_in_review(1999)'), 'out-of-range year must be rejected';
    -- 0038 (C-01): refuse unfinished current year unless Dec 31; allow saving & refreshing finished year
    select * into v_yir_tl_a from public.save_year_in_review_to_timeline(v_yr - 1);
    perform t.logout();

    perform t.login('B');
    select * into v_yir_tl_b from public.save_year_in_review_to_timeline(v_yr - 1);
    -- Member B CAN delete shared playlist song
    delete from public.playlist_items where id = v_song_id;
    assert not exists (select 1 from public.playlist_items where id = v_song_id),
      'member B must be able to remove a shared playlist song';
    perform t.logout();
    assert v_yir_tl_a.id = v_yir_tl_b.id,
      'save_year_in_review_to_timeline must create strictly ONE row per year';

    -- Stranger C & anon blocked from year_in_review RPCs
    perform t.login('C');
    assert t.fails(format('select public.year_in_review(%s)', v_yr)), 'stranger called year_in_review';
    assert t.fails(format('select public.save_year_in_review_to_timeline(%s)', v_yr)),
      'stranger called save_year_in_review_to_timeline';
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails(format('select public.year_in_review(%s)', v_yr)), 'anon called year_in_review';
    assert t.fails(format('select public.save_year_in_review_to_timeline(%s)', v_yr)),
      'anon called save_year_in_review_to_timeline';
    perform t.logout();

    -- 49c. profiles.evening_nudge_notified_day is service_role-only (blocked for authenticated)
    perform t.login('A');
    assert t.fails(format('update public.profiles set evening_nudge_notified_day = %L::date where id = %L', d0, a)),
      'authenticated updated evening_nudge_notified_day';
    perform t.logout();
  end;

  -- =========================================================================
  -- Section 48: Phase 9 QA function privilege lockdown (0036_phase9_qa_fixes.sql)
  -- =========================================================================
  declare
    v_anon_leaks text;
    v_trg_leaks text;
  begin
    -- anon cannot call the 7 locked-down SECURITY DEFINER functions; ping() stays ok
    perform t.logout();
    perform set_config('role', 'anon', true);
    assert t.fails('select public.can_view_selfie(''a/x.jpg'')'), 'anon called can_view_selfie';
    assert t.fails(format('select public.i_answered_question(%L)', gen_random_uuid())), 'anon called i_answered_question';
    assert t.fails(format('select public.i_submitted_review(%L::date)', d0)), 'anon called i_submitted_review';
    assert t.fails(format('select public.i_answered_quiz(%L)', gen_random_uuid())), 'anon called i_answered_quiz';
    assert t.fails(format('select public.i_posted_selfie(%L::date)', d0)), 'anon called i_posted_selfie';
    assert t.fails('select * from public.upcoming_capsules()'), 'anon called upcoming_capsules';
    assert t.fails('select * from public.upcoming_letters()'), 'anon called upcoming_letters';
    assert public.ping() = 'ok', 'anon must still be able to call ping()';
    perform t.logout();

    -- authenticated member A cannot call trigger limit_profiles(), can still call ping & countdown RPCs
    perform t.login('A');
    assert t.fails('select public.limit_profiles()'), 'authenticated called trigger limit_profiles()';
    assert public.ping() = 'ok', 'authenticated must still be able to call ping()';
    perform * from public.upcoming_capsules();
    perform * from public.upcoming_letters();
    perform t.logout();

    -- Catalog-wide guard: ONLY ping() executable by anon; ZERO triggers executable by authenticated
    select string_agg(p.proname, ', ' order by p.proname)
      into v_anon_leaks
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname <> 'ping'
       and has_function_privilege('anon', p.oid, 'execute');
    assert v_anon_leaks is null, 'functions still executable by anon: ' || coalesce(v_anon_leaks, '');

    select string_agg(p.proname, ', ' order by p.proname)
      into v_trg_leaks
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prorettype = 'trigger'::regtype
       and has_function_privilege('authenticated', p.oid, 'execute');
    assert v_trg_leaks is null, 'trigger functions still executable by authenticated: ' || coalesce(v_trg_leaks, '');
  end;

  -- 0038 (C-01): Year in Review refuses future/unfinished year and refreshes existing row
  declare
    v_a_tz text := coalesce((select timezone from public.profiles where id = a), 'UTC');
    v_cur_year int := extract(year from (now() at time zone v_a_tz))::int;
    v_past_year int := v_cur_year - 1;
    v_is_dec31 boolean := extract(month from (now() at time zone v_a_tz)) = 12
                          and extract(day from (now() at time zone v_a_tz)) = 31;
    v_yir_row public.timeline_events%rowtype;
    v_yir_row2 public.timeline_events%rowtype;
    v_yir_count int;
  begin
    perform t.login('A');
    assert t.fails(format('select public.save_year_in_review_to_timeline(%s)', v_cur_year + 1)), 'must refuse future year';
    if not v_is_dec31 then
      assert t.fails(format('select public.save_year_in_review_to_timeline(%s)', v_cur_year)), 'must refuse unfinished current year';
    end if;
    select * into v_yir_row from public.save_year_in_review_to_timeline(v_past_year);
    assert v_yir_row.id is not null, 'past year recap saved';
    select * into v_yir_row2 from public.save_year_in_review_to_timeline(v_past_year);
    assert v_yir_row2.id = v_yir_row.id, 'refresh must reuse same row';
    select count(*)::int into v_yir_count
      from public.timeline_events
     where title = 'Our ' || v_past_year::text || ' in Review' and deleted_at is null;
    assert v_yir_count = 1, 'only one recap row per year';
    delete from public.timeline_events where id = v_yir_row.id;
    perform t.logout();
  end;

  -- 0039 (C-06, C-09, C-12): recap streak matches show_up_streak_summary, quiz verdict subject-only, playlist event
  declare
    v_sum jsonb;
    v_range int;
    v_qq uuid;
    v_qa_a uuid;
    v_qa_b uuid;
    v_verdict_row public.quiz_answers%rowtype;
    v_pl_id uuid;
  begin
    perform t.login('A');
    v_sum := public.show_up_streak_summary();
    v_range := public.show_up_streak_in_range(null, null);
    assert (v_sum->>'best')::int = v_range, 'recap streak helper must match show_up_streak_summary best';

    insert into public.quiz_questions(created_by, text, category)
      values (a, 'C-09 Verdict Test Question?', 'silly') returning id into v_qq;
    insert into public.quiz_answers(question_id, about_id, answered_by, answer)
      values (v_qq, a, a, 'Chai') returning id into v_qa_a;
    perform t.logout();

    perform t.login('B');
    insert into public.quiz_answers(question_id, about_id, answered_by, guess)
      values (v_qq, a, b, 'Tea') returning id into v_qa_b;
    assert t.fails(format('select public.set_quiz_verdict(%L, %L, ''yes'')', v_qq, a)),
      'only the about_id person may set verdict';
    perform t.logout();

    perform t.login('A');
    select * into v_verdict_row from public.set_quiz_verdict(v_qq, a, 'close');
    assert v_verdict_row.verdict = 'close', 'verdict should be saved as close';
    update public.quiz_answers set verdict = 'yes' where id = v_qa_b;
    assert (select verdict from public.quiz_answers where id = v_qa_b) = 'close',
      'direct verdict update must be blocked';

    insert into public.playlist_items(created_by, title, url)
      values (a, 'C-12 Event Song', 'https://example.com/song') returning id into v_pl_id;
    assert exists (
      select 1 from public.events_feed
       where type = 'playlist_added' and payload->>'playlist_id' = v_pl_id::text
    ), 'playlist_added event must be emitted';
    delete from public.playlist_items where id = v_pl_id;
    assert not exists (
      select 1 from public.events_feed
       where type = 'playlist_added' and payload->>'playlist_id' = v_pl_id::text
    ), 'playlist_added event must clean up on delete';
    perform t.logout();
  end;

  -- 0040 (CP-01..CP-03, S-14, S-15, R-03, R-04): romantic pack, moods, love_tank, custom_feelings
  declare
    v_cf_id uuid;
  begin
    assert (select count(*) from public.questions where category = 'romantic') >= 60, 'CP-01 romantic questions seeded';
    assert (select count(*) from public.quiz_questions where category = 'romantic') >= 8, 'CP-02 romantic quiz seeded';
    assert (select count(*) from public.this_or_that_pairs) >= 30, 'CP-03 pairs seeded';

    perform t.login('A');
    insert into public.custom_feelings(emoji, label) values ('🫶', 'Squeeze me') returning id into v_cf_id;
    assert t.n('select count(*) from public.custom_feelings') >= 1, 'member A reads custom_feelings';
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.custom_feelings where id = %L', v_cf_id)) = 1, 'member B reads custom_feelings';
    delete from public.custom_feelings where id = v_cf_id;
    perform t.logout();

    perform t.login('C');
    assert t.n('select count(*) from public.custom_feelings') = 0, 'stranger C blocked from custom_feelings';
    assert t.fails('insert into public.custom_feelings(emoji, label) values (''x'', ''nope'')'), 'stranger C cannot insert custom_feelings';
    perform t.logout();
  end;

  -- 0041 (N-01, N-02): special_dates RLS & creator-only delete
  declare
    v_sd_id uuid;
  begin
    perform t.login('A');
    insert into public.special_dates(title, day, kind, emoji)
      values ('Zuzu Birthday', '2027-05-14', 'birthday', '🎂') returning id into v_sd_id;
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.special_dates where id = %L', v_sd_id)) = 1, 'member B reads special_dates';
    delete from public.special_dates where id = v_sd_id;
    assert t.n(format('select count(*) from public.special_dates where id = %L', v_sd_id)) = 1, 'member B cannot delete A special date';
    perform t.logout();

    perform t.login('C');
    assert t.n('select count(*) from public.special_dates') = 0, 'stranger C blocked from special_dates';
    perform t.logout();

    perform t.login('A');
    delete from public.special_dates where id = v_sd_id;
    perform t.logout();
  end;

  -- 0042 (Stage 6): reactions privacy/sealed-target/cascade, open_when isolation,
  -- promises lifecycle/edit/request, voice delete guard, timeline 30d + other_side,
  -- expanded On This Day, selfie 24h post-expiry confirm, photo_strips dual opt-in
  declare
    v_note_id uuid;
    v_draft_id uuid;
    v_ow_id uuid;
    v_ow_opened_row public.letters%rowtype;
    v_pr_id uuid;
    v_vn_id uuid;
    v_tl_id uuid;
    v_sf_id uuid;
    v_ps_id uuid;
    v_today date := (now() at time zone 'utc')::date;
    v_prev_day date := ((now() at time zone 'utc')::date - interval '1 month')::date;
  begin
    -- Reactions: private keep stays private, visible kind shared, draft/sealed rejected, cascade delete works
    perform t.login('A');
    insert into public.notes(author_id, kind, body, is_draft)
      values (a, 'sweet', 'Stage 6 sweet note', false) returning id into v_note_id;
    insert into public.notes(author_id, kind, body, is_draft)
      values (a, 'wish', 'Stage 6 private draft', true) returning id into v_draft_id;
    perform public.upsert_reaction('notes', v_note_id, null, null, true);
    assert t.n(format('select count(*) from public.reactions where target_id = %L', v_note_id)) = 1, 'A sees own keep reaction';
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.reactions where target_id = %L', v_note_id)) = 0, 'B cannot see A private keep-only reaction';
    assert t.fails(format('select public.upsert_reaction(''notes'', %L, ''heart'', null, false)', v_draft_id)), 'B cannot react to A draft note';
    perform public.upsert_reaction('notes', v_note_id, 'heart', 'So sweet', false);
    perform t.logout();

    perform t.login('A');
    assert t.n(format('select count(*) from public.reactions where target_id = %L and kind = ''heart''', v_note_id)) = 1, 'A sees B heart reaction';
    delete from public.notes where id = v_note_id;
    assert t.n(format('select count(*) from public.reactions where target_id = %L', v_note_id)) = 0, 'reactions cascade deleted when note deleted';
    delete from public.notes where id = v_draft_id;
    perform t.logout();

    -- Open-when letters: sealed body isolated from direct SELECT, metadata visible, open_letter reveals it
    perform t.login('A');
    insert into public.letters(from_id, to_id, body, deliver_at, open_when, open_when_label, wax_color, pressed_flower, handwriting_font, lipstick_mark)
      values (a, b, 'Secret open-when love', now() - interval '1 minute', 'miss_me', 'When you miss me', 'gold', 'sakura', 'hand', true)
      returning id into v_ow_id;
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.letters where id = %L', v_ow_id)) = 0, 'B cannot directly SELECT sealed open_when letter body';
    assert t.n(format('select count(*) from public.open_when_letters_meta() where id = %L', v_ow_id)) = 1, 'B sees sealed open_when envelope metadata';
    assert t.fails(format('select public.upsert_reaction(''letters'', %L, ''heart'', null, false)', v_ow_id)), 'B cannot react to unopened open_when letter';
    select * into v_ow_opened_row from public.open_letter(v_ow_id);
    assert v_ow_opened_row.body = 'Secret open-when love', 'open_letter returns full body to receiver';
    assert v_ow_opened_row.opened_at is not null, 'open_letter stamps opened_at';
    assert t.n(format('select count(*) from public.letters where id = %L', v_ow_id)) = 1, 'B can read open_when letter after opening';
    perform public.upsert_reaction('letters', v_ow_id, 'tears', 'Crying happy tears', true);
    perform t.logout();

    -- Promises: 24h giver edit while unredeemed, receiver redeem -> kept (fulfilled_at), cannot undo kept
    perform t.login('A');
    insert into public.promises(from_id, to_id, title, description)
      values (a, b, 'Ten kisses', 'Right now') returning id into v_pr_id;
    update public.promises set title = 'Twenty kisses' where id = v_pr_id;
    assert (select title from public.promises where id = v_pr_id) = 'Twenty kisses', 'giver edits promise within 24h';
    perform t.logout();

    perform t.login('B');
    assert t.fails(format('update public.promises set fulfilled_at = now() where id = %L', v_pr_id)), 'cannot mark kept before redeeming';
    update public.promises set redeemed_at = now() where id = v_pr_id;
    assert (select fulfilled_at is null from public.promises where id = v_pr_id), 'redeeming does not auto-fulfill';
    update public.promises set fulfilled_at = now() where id = v_pr_id;
    assert (select fulfilled_at is not null from public.promises where id = v_pr_id), 'receiver marks promise kept';
    assert t.fails(format('update public.promises set fulfilled_at = null where id = %L', v_pr_id)), 'kept promise cannot be undone';
    perform t.logout();

    perform t.login('A');
    assert t.fails(format('update public.promises set title = ''Changed'' where id = %L', v_pr_id)), 'giver cannot edit redeemed promise';
    perform t.logout();

    -- Voice notes: peaks accepted, delete blocked when favorited
    perform t.login('A');
    insert into public.voice_notes(from_id, to_id, storage_path, duration_s, peaks)
      values (a, b, a::text || '/s6-test.webm', 8, array[10,25,60,40,15]::smallint[])
      returning id into v_vn_id;
    perform t.logout();

    perform t.login('B');
    update public.voice_notes set favorited = true where id = v_vn_id;
    perform t.logout();

    perform t.login('A');
    assert t.fails(format('delete from public.voice_notes where id = %L', v_vn_id)), 'cannot delete voice note partner favorited';
    perform t.logout();

    -- Timeline: partner writes other_side, creator cannot overwrite other_side
    perform t.login('A');
    insert into public.timeline_events(created_by, title, event_date, description)
      values (a, 'Stage 6 milestone', v_prev_day, 'Creator story') returning id into v_tl_id;
    assert t.fails(format('update public.timeline_events set other_side = ''mine'' where id = %L', v_tl_id)), 'creator cannot write other_side';
    perform t.logout();

    perform t.login('B');
    update public.timeline_events set other_side = 'And my sweet side' where id = v_tl_id;
    assert (select other_side from public.timeline_events where id = v_tl_id) = 'And my sweet side', 'partner writes other_side';
    perform t.logout();

    -- Selfies: allow confirm within 24h after image_deleted_at
    delete from public.selfies where author_id in (a, b) and day = v_today;
    insert into public.selfies(author_id, day, storage_path, status)
      values (a, v_today, a::text || '/s6-a.jpg', 'pending')
      returning id into v_sf_id;
    update public.selfies
       set storage_path = null,
           image_expires_at = now() - interval '2 hours',
           image_deleted_at = now() - interval '2 hours'
     where id = v_sf_id;
    perform t.login('B');
    insert into public.selfies(author_id, day, storage_path, status)
      values (b, v_today, b::text || '/s6-b.jpg', 'pending');
    update public.selfies set status = 'confirmed' where id = v_sf_id;
    assert (select status from public.selfies where id = v_sf_id) = 'confirmed', 'partner can confirm selfie within 24h after photo expires';
    perform t.logout();

    -- Photo strips: dual opt-in enforced before photo_path can be set
    perform t.login('A');
    insert into public.photo_strips(day, yes_a, yes_b, photo_path)
      values (v_today, true, true, 'strips/' || a::text || '/today.jpg') returning id into v_ps_id;
    assert (select yes_b = false from public.photo_strips where id = v_ps_id), 'A cannot force yes_b';
    assert (select photo_path is null from public.photo_strips where id = v_ps_id), 'strip photo_path blocked until both say yes';
    perform t.logout();

    perform t.login('B');
    update public.photo_strips set yes_b = true, photo_path = 'strips/' || b::text || '/today.jpg' where id = v_ps_id;
    assert (select photo_path from public.photo_strips where id = v_ps_id) = 'strips/' || b::text || '/today.jpg', 'strip saves once both say yes';
    perform t.logout();

    -- Cleanup Stage 6 test records
    delete from public.photo_strips where id = v_ps_id;
    delete from public.selfies where author_id in (a, b) and day = v_today;
    delete from public.timeline_events where id = v_tl_id;
    delete from public.voice_notes where id = v_vn_id;
    delete from public.promises where id = v_pr_id;
    delete from public.letters where id = v_ow_id;
  end;

  -- 0043 (Stage 7): date_plans, trivia_rounds, goals auto_water + 1/hr water + undo,
  -- wishlist pre-reveal unlimited edit/delete + private wishlist_claims,
  -- planted_surprises unfound privacy + find RPC, love_reasons 1/day reveal privacy
  declare
    v_dp_id uuid;
    v_goal_id uuid;
    v_wish_id uuid;
    v_ps_id uuid;
    v_lr_id uuid;
    v_lr_res jsonb;
  begin
    -- date_plans
    perform t.login('A');
    insert into public.date_plans(title, day, where_text)
      values ('Rooftop tea', current_date + 3, 'Home balcony') returning id into v_dp_id;
    perform t.logout();

    perform t.login('B');
    update public.date_plans set status = 'yes' where id = v_dp_id;
    assert (select status = 'yes' and answered_at is not null from public.date_plans where id = v_dp_id), 'B answers date plan yes';
    perform t.logout();

    perform t.login('C');
    assert t.n(format('select count(*) from public.date_plans where id = %L', v_dp_id)) = 0, 'stranger blocked from date_plans';
    perform t.logout();

    -- trivia_rounds
    perform t.login('A');
    insert into public.trivia_rounds(score, total) values (9, 10);
    assert t.n('select count(*) from public.trivia_rounds where score = 9') >= 1, 'member reads trivia_rounds';
    perform t.logout();

    -- goals: 1/hr water limit + 60s undo
    perform t.login('A');
    insert into public.goals(title, target, auto_water) values ('Save for our trip', 5, false) returning id into v_goal_id;
    perform public.water_goal(v_goal_id);
    assert (select progress from public.goals where id = v_goal_id) = 1, 'water_goal increments progress';
    assert t.fails(format('select public.water_goal(%L)', v_goal_id)), 'cannot water same goal twice within an hour';
    perform public.unwater_goal(v_goal_id);
    assert (select progress from public.goals where id = v_goal_id) = 0, 'unwater_goal undoes within 60s';
    perform t.logout();

    -- wishlist: unlimited pre-reveal edit/delete + private wishlist_claims
    perform t.login('A');
    insert into public.wishlist_items(title, revealed, price_hint)
      values ('Cozy scarf', false, '2') returning id into v_wish_id;
    perform t.logout();
    update public.wishlist_items set created_at = now() - interval '10 days' where id = v_wish_id;

    perform t.login('A');
    update public.wishlist_items set title = 'Soft cream scarf', revealed = true where id = v_wish_id;
    assert (select title from public.wishlist_items where id = v_wish_id) = 'Soft cream scarf', 'unrevealed wish editable after 24h (S-39)';
    perform t.logout();

    perform t.login('B');
    insert into public.wishlist_claims(item_id) values (v_wish_id);
    assert t.n(format('select count(*) from public.wishlist_claims where item_id = %L', v_wish_id)) = 1, 'claimer sees own claim';
    perform t.logout();

    perform t.login('A');
    assert t.n(format('select count(*) from public.wishlist_claims where item_id = %L', v_wish_id)) = 0, 'owner NEVER sees partner wishlist claim';
    perform t.logout();

    -- planted_surprises: hidden from recipient until found via RPC
    perform t.login('A');
    insert into public.planted_surprises(for_id, kind, body, spot)
      values (b, 'words', 'Look under your pillow tonight', 'window') returning id into v_ps_id;
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.planted_surprises where id = %L', v_ps_id)) = 0, 'recipient cannot see unfound planted surprise';
    assert (public.has_hidden_surprise_today()->>'has_surprise')::boolean = true, 'neutral hint shows surprise exists';
    perform public.find_planted_surprise('window');
    assert t.n(format('select count(*) from public.planted_surprises where id = %L and found_at is not null', v_ps_id)) = 1, 'recipient sees surprise after finding it';
    perform t.logout();

    -- love_reasons: unrevealed hidden from reader, 1/day reveal RPC works
    perform t.login('A');
    insert into public.love_reasons(for_id, number, body)
      values (b, 1, 'Your sleepy morning voice') returning id into v_lr_id;
    perform t.logout();

    perform t.login('B');
    assert t.n(format('select count(*) from public.love_reasons where id = %L', v_lr_id)) = 0, 'reader cannot see unrevealed love reason';
    v_lr_res := public.reveal_todays_love_reason();
    assert (v_lr_res->'today'->>'body') = 'Your sleepy morning voice', 'reveal_todays_love_reason returns today reason';
    assert t.n(format('select count(*) from public.love_reasons where id = %L', v_lr_id)) = 1, 'reader sees revealed reason';
    perform t.logout();

    -- Cleanup Stage 7 test rows
    delete from public.love_reasons where id = v_lr_id;
    delete from public.planted_surprises where id = v_ps_id;
    delete from public.wishlist_claims where item_id = v_wish_id;
    delete from public.wishlist_items where id = v_wish_id;
    delete from public.goals where id = v_goal_id;
    delete from public.date_plans where id = v_dp_id;
    delete from public.trivia_rounds where score = 9 and total = 10;
  end;

  -- =========================================================================
  -- Section 52: Stage 8 & 9 (0044) — vows, doodles, tuck ritual, search_home
  -- =========================================================================
  declare
    v_vow_id uuid;
    v_doodle_id uuid;
    v_sealed_let uuid;
    v_draft_note uuid;
    v_tuck_row public.goodnight_tucks%rowtype;
    v_usage jsonb;
    v_hits int;
    v_i int;
  begin
    -- 52a: little_vows dual-signing & max 20 guard
    perform t.login('A');
    insert into public.little_vows(body) values ('Always say goodnight') returning id into v_vow_id;
    assert (select signed_a and not signed_b from public.little_vows where id = v_vow_id),
      'creator A starts signed_a=true, signed_b=false';
    perform t.logout();

    perform t.login('B');
    update public.little_vows set signed_b = true where id = v_vow_id;
    assert (select signed_a and signed_b from public.little_vows where id = v_vow_id),
      'partner B can co-sign vow';
    perform t.logout();

    for v_i in 1..19 loop
      insert into public.little_vows(created_by, body, signed_a, signed_b)
        values (a, 'Vow #' || v_i, true, true);
    end loop;
    perform t.login('A');
    assert t.fails('insert into public.little_vows(body) values (''21st vow must fail'')'),
      'little_vows must cap at 20 rows';
    perform t.logout();
    delete from public.little_vows;

    -- 52b: doodles RLS
    perform t.login('A');
    insert into public.doodles(title, photo_path) values ('Heart sketch', 'doodles/' || a || '/h.png') returning id into v_doodle_id;
    perform t.logout();
    perform t.login('B');
    assert t.n(format('select count(*) from public.doodles where id = %L', v_doodle_id)) = 1, 'partner can see doodle';
    perform t.logout();
    delete from public.doodles where id = v_doodle_id;

    -- 52c: goodnight_tucks ritual RPC
    perform t.login('A');
    v_tuck_row := public.tuck_partner_in_ritual(d0, 'starry', 'Sweet dreams love', null, true);
    assert v_tuck_row.blanket = 'starry' and v_tuck_row.note = 'Sweet dreams love',
      'tuck_partner_in_ritual saves blanket and note';
    perform t.logout();
    delete from public.goodnight_tucks where id = v_tuck_row.id;

    -- 52d: search_home strictly obeys RLS (never leaks sealed letters or private drafts)
    perform t.login('A');
    insert into public.letters(to_id, body, deliver_at)
      values (b, 'Hidden future body SECRET_FUTURE_TERM', now() + interval '3 days')
      returning id into v_sealed_let;
    insert into public.notes(kind, body, tag, is_draft)
      values ('wish', 'Private draft SECRET_DRAFT_TERM', 'tiny', true)
      returning id into v_draft_note;
    perform t.logout();

    perform t.login('B');
    select count(*)::int into v_hits from public.search_home('SECRET_FUTURE_TERM');
    assert v_hits = 0, 'search_home must NEVER leak future sealed letters';
    select count(*)::int into v_hits from public.search_home('SECRET_DRAFT_TERM');
    assert v_hits = 0, 'search_home must NEVER leak partner private drafts';
    perform t.logout();

    delete from public.letters where id = v_sealed_let;
    delete from public.notes where id = v_draft_note;

    -- 52e: redesigned themes are locked until in room_unlocks (0045)
    delete from public.room_unlocks where item_key = 'theme_cozy_winter';
    perform t.login('A');
    assert t.fails(format('update public.profiles set accent_theme = ''cozy_winter'' where id = %L', a)),
      'locked Ocean Pearl (cozy_winter) theme must be blocked';
    perform t.logout();

    insert into public.room_unlocks(item_key) values ('theme_cozy_winter') on conflict (item_key) do nothing;

    perform t.login('A');
    update public.profiles set accent_theme = 'cozy_winter' where id = a;
    assert (select accent_theme from public.profiles where id = a) = 'cozy_winter',
      'unlocked Ocean Pearl (cozy_winter) theme allowed';
    update public.profiles set accent_theme = 'blush' where id = a;
    v_usage := public.storage_usage_summary();
    assert v_usage ? 'bytes_used' and v_usage ? 'percent', 'storage_usage_summary returns usage json';
    perform t.logout();
    delete from public.room_unlocks where item_key = 'theme_cozy_winter';

    -- 52f: pet_state RPCs
    perform t.login('A');
    assert (public.record_pet_treat_score(12)->>'best_treat_score')::int >= 12, 'record_pet_treat_score saves high score';
    perform public.append_pet_diary('Shared a cozy cup of tea together.');
    perform public.set_pet_second_species('bunny');
    perform public.set_pet_second_species(null);
    perform t.logout();

    -- 52g: letters body length limit raised to 4500 (0046)
    perform t.login('A');
    insert into public.letters(to_id, body, deliver_at)
      values (b, repeat('a', 4500), now() + interval '1 day')
      returning id into v_sealed_let;
    assert t.fails(format('insert into public.letters(to_id, body, deliver_at) values (%L, repeat(''a'', 4501), now() + interval ''1 day'')', b)),
      'letters over 4500 chars must be rejected';
    perform t.logout();
    delete from public.letters where id = v_sealed_let;
  end;

  raise notice 'ALL PRIVACY AND SELFIE-RULE CHECKS PASSED';
end $$;
