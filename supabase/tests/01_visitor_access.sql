-- Tickets 02, 08: visitors read only through get_tree.
begin;
\ir _helpers.psql

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name, style) values
  ('a0000000-0000-4000-a000-000000000001', :user_a, 'testvisible', 'Visible', 'rose'),
  ('a0000000-0000-4000-a000-000000000002', :user_a, 'testcollapsed', 'Collapsed', 'classic');
update christmas_tree.trees set deleted_at = now() where slug = 'testcollapsed';
select tests.add_files(
  'a0000000-0000-4000-a000-000000000001/t1.webp', 'a0000000-0000-4000-a000-000000000001/f1.webp',
  'a0000000-0000-4000-a000-000000000001/t2.webp', 'a0000000-0000-4000-a000-000000000001/f2.webp',
  'a0000000-0000-4000-a000-000000000001/t3.webp', 'a0000000-0000-4000-a000-000000000001/f3.webp',
  'a0000000-0000-4000-a000-000000000002/t.webp',  'a0000000-0000-4000-a000-000000000002/f.webp');
-- Inserted out of order to prove get_tree sorts by position.
insert into christmas_tree.photos (tree_id, thumb_path, full_path, caption, signed_by, position) values
  ('a0000000-0000-4000-a000-000000000001', 'a0000000-0000-4000-a000-000000000001/t3.webp', 'a0000000-0000-4000-a000-000000000001/f3.webp', '第三张', null, 3),
  ('a0000000-0000-4000-a000-000000000001', 'a0000000-0000-4000-a000-000000000001/t1.webp', 'a0000000-0000-4000-a000-000000000001/f1.webp', '第一张', 'Kun', 1),
  ('a0000000-0000-4000-a000-000000000001', 'a0000000-0000-4000-a000-000000000001/t2.webp', 'a0000000-0000-4000-a000-000000000001/f2.webp', null, null, 2);
-- Photos on the collapsed tree exist, but must not be returned.
update christmas_tree.trees set deleted_at = null where slug = 'testcollapsed';
insert into christmas_tree.photos (tree_id, thumb_path, full_path, position) values
  ('a0000000-0000-4000-a000-000000000002', 'a0000000-0000-4000-a000-000000000002/t.webp', 'a0000000-0000-4000-a000-000000000002/f.webp', 1);
update christmas_tree.trees set deleted_at = now() where slug = 'testcollapsed';

:as_anon
select tests.throws('anon cannot SELECT trees', 'select * from christmas_tree.trees', 'permission denied');
select tests.throws('anon cannot SELECT photos', 'select * from christmas_tree.photos', 'permission denied');
select tests.throws('anon cannot INSERT trees', $$insert into christmas_tree.trees (owner_id, slug, name) values ('aaaaaaaa-0000-4000-a000-00000000000a', 'x', 'x')$$, 'permission denied');
select tests.throws('anon cannot call create_tree', $$select christmas_tree.create_tree('x')$$, 'permission denied');
select tests.throws('anon cannot call reorder_photos', $$select christmas_tree.reorder_photos('a0000000-0000-4000-a000-000000000001', '{}')$$, 'permission denied');

select tests.ok('get_tree returns null for an unknown slug',
  christmas_tree.get_tree('no-such-tree') is null);

select tests.ok('get_tree returns the style',
  christmas_tree.get_tree('testvisible') ->> 'style' = 'rose');

select tests.ok('get_tree returns photos ordered by position',
  (select array_agg((p ->> 'position')::int order by ord)
     from jsonb_array_elements(christmas_tree.get_tree('testvisible') -> 'photos') with ordinality as x(p, ord))
  = array[1, 2, 3]);

select tests.ok('get_tree photo carries paths, caption, signed_by and position',
  christmas_tree.get_tree('testvisible') -> 'photos' -> 0 = jsonb_build_object(
    'thumb_path', 'a0000000-0000-4000-a000-000000000001/t1.webp',
    'full_path',  'a0000000-0000-4000-a000-000000000001/f1.webp',
    'caption',    '第一张',
    'signed_by',  'Kun',
    'position',   1));

select tests.ok('get_tree exposes only style and photos (no owner_id, no ids)',
  (select array_agg(k order by k) from jsonb_object_keys(christmas_tree.get_tree('testvisible')) k)
  = array['photos', 'style']
  and christmas_tree.get_tree('testvisible')::text !~ 'aaaaaaaa-0000');

select tests.ok('get_tree on a collapsed tree returns exactly {"collapsed": true}',
  christmas_tree.get_tree('testcollapsed') = '{"collapsed": true}'::jsonb);

:as_a
select tests.ok('get_tree works for authenticated callers too',
  jsonb_array_length(christmas_tree.get_tree('testvisible') -> 'photos') = 3);

\ir _report.psql
