-- A tree can have a 4-digit PIN: get_tree then shows nothing without it, five
-- wrong tries lock it (1 minute, doubling every five more), the right PIN
-- lifts a lock that ran out but keeps the count, and a read-only call (GET)
-- never checks a PIN. Only the owner sets it; the hash is readable by nobody.
begin;
\ir _helpers.psql

-- get_tree in a read-only transaction, as PostgREST runs a GET. The read-only
-- part is a subtransaction rolled back afterwards, so the test can write its
-- result; an error inside comes back as {"error": ...} instead of stopping.
create function tests.get_tree_read_only(slug text, pin text)
returns jsonb language plpgsql as $$
declare r jsonb; err text;
begin
  begin
    set local transaction_read_only = on;
    r := christmas_tree.get_tree(slug, pin);
    raise exception 'tests_read_only_done';
  exception when others then
    if sqlerrm <> 'tests_read_only_done' then err := sqlerrm; end if;
  end;
  return case when err is null then r else jsonb_build_object('error', err) end;
end $$;

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values
  ('c0000000-0000-4000-a000-000000000001', :user_a, 'testpinned', 'Pinned'),
  ('c0000000-0000-4000-a000-000000000002', :user_a, 'testopen', 'Open');
select tests.add_files(
  'c0000000-0000-4000-a000-000000000001/t.webp', 'c0000000-0000-4000-a000-000000000001/f.webp',
  'c0000000-0000-4000-a000-000000000002/t.webp', 'c0000000-0000-4000-a000-000000000002/f.webp');
insert into christmas_tree.photos (tree_id, thumb_path, full_path, caption) values
  ('c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000001/t.webp', 'c0000000-0000-4000-a000-000000000001/f.webp', 'secret'),
  ('c0000000-0000-4000-a000-000000000002', 'c0000000-0000-4000-a000-000000000002/t.webp', 'c0000000-0000-4000-a000-000000000002/f.webp', 'open');

-- Setting a PIN: owner only, exactly 4 digits.
:as_anon
select tests.throws('anon cannot call set_tree_pin',
  $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '1234')$$, 'permission denied');
:as_b
select tests.throws('B cannot set a PIN on A''s tree',
  $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '1234')$$, '^tree_not_found$');
:as_a
select tests.throws('3 digits are refused', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '123')$$, '^invalid_pin$');
select tests.throws('5 digits are refused', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '12345')$$, '^invalid_pin$');
select tests.throws('letters are refused', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '12a4')$$, '^invalid_pin$');
select tests.throws('non-ASCII digits are refused', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '١٢٣٤')$$, '^invalid_pin$');
select tests.throws('an empty PIN is refused (null clears)', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '')$$, '^invalid_pin$');
select tests.throws('an unknown tree is tree_not_found', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-0000000000ff', '1234')$$, '^tree_not_found$');
select tests.ok('A sees no PIN yet', (select not has_pin from christmas_tree.trees where slug = 'testpinned'));
select tests.lives('A sets PIN 0420', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '0420')$$);
select tests.ok('A sees that the tree has a PIN', (select has_pin from christmas_tree.trees where slug = 'testpinned'));
select tests.ok('the other tree has none', (select not has_pin from christmas_tree.trees where slug = 'testopen'));

-- The hash is readable by nobody but the database.
select tests.throws('the owner cannot read pin_hash', $$select pin_hash from christmas_tree.trees$$, 'permission denied');
select tests.throws('the owner cannot select * (it would include pin_hash)', $$select * from christmas_tree.trees$$, 'permission denied');
select tests.throws('the owner cannot write pin_hash directly', $$update christmas_tree.trees set pin_hash = 'x'$$, 'permission denied');
select tests.throws('the owner cannot reset the count directly', $$update christmas_tree.trees set pin_failed_count = 0$$, 'permission denied');
select tests.lives('the owner still reads the columns the site uses',
  $$select id, owner_id, slug, name, style, created_at, deleted_at, has_pin from christmas_tree.trees$$);
:as_anon
select tests.throws('anon cannot read pin_hash', $$select pin_hash from christmas_tree.trees$$, 'permission denied');
:as_admin
select tests.ok('stored as a bcrypt hash, not the PIN', (select pin_hash like '$2a$%' and pin_hash <> '0420' from christmas_tree.trees where slug = 'testpinned'));

:as_anon
-- No PIN: as before.
select tests.ok('a tree without a PIN still returns its photos',
  christmas_tree.get_tree('testopen') -> 'photos' -> 0 ->> 'caption' = 'open');
select tests.ok('a pin sent to a tree without one is ignored',
  christmas_tree.get_tree('testopen', '9999') -> 'photos' -> 0 ->> 'caption' = 'open');

-- PIN, none sent.
select tests.ok('no PIN sent: only {"pin_required": true}',
  christmas_tree.get_tree('testpinned') = '{"pin_required": true}'::jsonb);
:as_admin
select tests.ok('no PIN sent does not count as a try',
  (select pin_failed_count = 0 from christmas_tree.trees where slug = 'testpinned'));

-- Wrong PIN.
:as_anon
select tests.ok('a wrong PIN: {"pin_required": true, "wrong": true}, no photos or paths',
  christmas_tree.get_tree('testpinned', '1111') = '{"pin_required": true, "wrong": true}'::jsonb);

-- Right PIN.
select tests.ok('the right PIN returns the photos',
  christmas_tree.get_tree('testpinned', '0420') -> 'photos' -> 0 ->> 'caption' = 'secret');
:as_admin
select tests.ok('the right PIN keeps the count of wrong tries', (select pin_failed_count = 1 from christmas_tree.trees where slug = 'testpinned'));

-- Read-only (a GET): the PIN is not checked, so neither an answer nor an error tells right from wrong.
:as_anon
select tests.ok('read-only, the right PIN gets only {"pin_required": true}',
  tests.get_tree_read_only('testpinned', '0420') = '{"pin_required": true}'::jsonb);
select tests.ok('read-only, a wrong PIN gets the same, and no error from a refused write',
  tests.get_tree_read_only('testpinned', '1111') = '{"pin_required": true}'::jsonb);
select tests.ok('read-only, no PIN gets the same',
  tests.get_tree_read_only('testpinned', null) = '{"pin_required": true}'::jsonb);
select tests.ok('read-only, a tree without a PIN still returns its photos',
  tests.get_tree_read_only('testopen', null) -> 'photos' -> 0 ->> 'caption' = 'open');
:as_admin
select tests.ok('read-only tries are not counted', (select pin_failed_count = 1 from christmas_tree.trees where slug = 'testpinned'));

-- Five wrong in all, a right PIN between them or not: locked for 1 minute, and the right PIN does not open it.
:as_anon
select christmas_tree.get_tree('testpinned', p) from unnest(array['2222', '3333', '4444']) p;
:as_admin
select tests.ok('the right PIN in between did not restart the count: four wrong so far',
  (select pin_failed_count = 4 and pin_locked_until is null from christmas_tree.trees where slug = 'testpinned'));
:as_anon
select tests.ok('the 5th wrong try locks the tree for 1 minute',
  christmas_tree.get_tree('testpinned', '5555')
  = jsonb_build_object('pin_required', true, 'wrong', true, 'locked_until', now() + interval '1 minute'));
select tests.ok('while locked even the right PIN gets only pin_required and locked_until',
  christmas_tree.get_tree('testpinned', '0420') = jsonb_build_object('pin_required', true, 'locked_until', now() + interval '1 minute'));
select tests.ok('while locked no PIN gets the same',
  christmas_tree.get_tree('testpinned') = jsonb_build_object('pin_required', true, 'locked_until', now() + interval '1 minute'));
:as_admin
select tests.ok('tries during the lock are not counted', (select pin_failed_count = 5 from christmas_tree.trees where slug = 'testpinned'));

-- The lock ran out; five more wrong: 2 minutes.
update christmas_tree.trees set pin_locked_until = now() - interval '1 second' where slug = 'testpinned';
:as_anon
select christmas_tree.get_tree('testpinned', p) from unnest(array['1111', '2222', '3333', '4444']) p;
select tests.ok('after five more wrong tries the lock doubles to 2 minutes',
  christmas_tree.get_tree('testpinned', '5555') ->> 'locked_until' = to_jsonb(now() + interval '2 minutes') #>> '{}');
:as_admin
update christmas_tree.trees set pin_locked_until = now() - interval '1 second' where slug = 'testpinned';
:as_anon
select christmas_tree.get_tree('testpinned', p) from unnest(array['1111', '2222', '3333', '4444', '5555']) p;
:as_admin
select tests.ok('and then to 4 minutes', (select pin_locked_until = now() + interval '4 minutes' from christmas_tree.trees where slug = 'testpinned'));

-- After the lock, the right PIN opens it and drops the lock, but the count stays:
-- a visitor who knows the PIN cannot reset the ladder for someone guessing.
update christmas_tree.trees set pin_locked_until = now() - interval '1 second' where slug = 'testpinned';
:as_anon
select tests.ok('after the lock the right PIN returns the photos',
  christmas_tree.get_tree('testpinned', '0420') -> 'photos' -> 0 ->> 'thumb_path' like 'c0000000-0000-4000-a000-000000000001/%');
:as_admin
select tests.ok('the right PIN dropped the lock and kept the count at 15',
  (select pin_failed_count = 15 and pin_locked_until is null from christmas_tree.trees where slug = 'testpinned'));
:as_anon
select christmas_tree.get_tree('testpinned', p) from unnest(array['1111', '2222', '3333', '4444']) p;
select tests.ok('five more wrong tries after it lock for 8 minutes, not back to 1',
  christmas_tree.get_tree('testpinned', '5555') ->> 'locked_until' = to_jsonb(now() + interval '8 minutes') #>> '{}');

-- Changing the PIN starts over; the old one stops working.
:as_a
select tests.lives('A changes the PIN to 9876', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', '9876')$$);
:as_admin
select tests.ok('a new PIN clears the count and the lock',
  (select pin_failed_count = 0 and pin_locked_until is null from christmas_tree.trees where slug = 'testpinned'));
:as_anon
select tests.ok('the old PIN is now wrong', (christmas_tree.get_tree('testpinned', '0420') ->> 'wrong')::boolean);
select tests.ok('the new PIN opens it', christmas_tree.get_tree('testpinned', '9876') ? 'photos');

-- A deleted tree says so before asking for a PIN.
:as_a
update christmas_tree.trees set deleted_at = now() where slug = 'testpinned';
:as_anon
select tests.ok('a deleted tree with a PIN answers {"collapsed": true}',
  christmas_tree.get_tree('testpinned') = '{"collapsed": true}'::jsonb
  and christmas_tree.get_tree('testpinned', '1111') = '{"collapsed": true}'::jsonb);
:as_a
update christmas_tree.trees set deleted_at = null where slug = 'testpinned';

-- Clearing the PIN.
select tests.lives('A removes the PIN (null)', $$select christmas_tree.set_tree_pin('c0000000-0000-4000-a000-000000000001', null)$$);
select tests.ok('A sees no PIN', (select not has_pin from christmas_tree.trees where slug = 'testpinned'));
:as_anon
select tests.ok('without a PIN visitors get the photos again', christmas_tree.get_tree('testpinned') ? 'photos');

\ir _report.psql
