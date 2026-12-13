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

  -- 16. Phase 3 (0003): question of the day, answers, weekly reviews, notes, care packages, moods
  -- 16a. Question of the day: same for both, different tomorrow, nothing far away, members only
  assert (select count(*) from public.questions where category in ('gentle', 'fun', 'deep')) >= 150, 'at least 150 seeded questions';
  perform t.login('A'); select x.question_id into q1 from public.todays_question(d0) x; perform t.logout();
  perform t.login('B'); select x.question_id into q2 from public.todays_question(d0) x; perform t.logout();
  assert q1 is not null and q1 = q2, 'both people must get the same question today';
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
  perform t.login('B'); perform public.set_wish_status(wish, 'resolved'); perform t.logout();
  assert (select status = 'resolved' and resolved_at is not null from public.notes where id = wish), 'resolved must set resolved_at';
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

  raise notice 'ALL PRIVACY AND SELFIE-RULE CHECKS PASSED';
end $$;
