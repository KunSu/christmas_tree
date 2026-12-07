-- Ticket 07: the owner may change only caption, signed_by and position, may
-- delete photos and reorder them in one call; nobody else can touch them.
begin;
\ir _helpers.psql

\set tree_a '''a0000000-0000-4000-a000-000000000001'''
\set p1 '''c0000000-0000-4000-a000-000000000001'''
\set p2 '''c0000000-0000-4000-a000-000000000002'''
\set p3 '''c0000000-0000-4000-a000-000000000003'''

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values (:tree_a, :user_a, 'testedit', 'Edit');
select tests.add_files(:tree_a || '/t1.webp', :tree_a || '/f1.webp', :tree_a || '/t2.webp',
                       :tree_a || '/f2.webp', :tree_a || '/t3.webp', :tree_a || '/f3.webp');
insert into christmas_tree.photos (id, tree_id, thumb_path, full_path, caption, position) values
  (:p1, :tree_a, :tree_a || '/t1.webp', :tree_a || '/f1.webp', 'one', 1),
  (:p2, :tree_a, :tree_a || '/t2.webp', :tree_a || '/f2.webp', 'two', 2),
  (:p3, :tree_a, :tree_a || '/t3.webp', :tree_a || '/f3.webp', 'three', 3);

-- Visitor's view of the order, as a caption array.
create function tests.visitor_order() returns text[] language sql security definer as $$
  select array_agg(p ->> 'caption' order by (p ->> 'position')::int)
    from jsonb_array_elements(christmas_tree.get_tree('testedit') -> 'photos') p
$$;
grant execute on function tests.visitor_order() to authenticated, anon;

:as_a
select tests.ok('A sees own photos', (select count(*) from christmas_tree.photos) = 3);
select tests.affects('A edits a caption', $$update christmas_tree.photos set caption = '新的留言' where id = 'c0000000-0000-4000-a000-000000000001'$$, 1);
select tests.affects('A edits a signature', $$update christmas_tree.photos set signed_by = 'Kun' where id = 'c0000000-0000-4000-a000-000000000001'$$, 1);
select tests.affects('A clears a caption', $$update christmas_tree.photos set caption = null where id = 'c0000000-0000-4000-a000-000000000002'$$, 1);
select tests.ok('the visitor sees the edited caption and signature',
  christmas_tree.get_tree('testedit') -> 'photos' -> 0 @> '{"caption": "新的留言", "signed_by": "Kun"}');
-- Put the captions back so the order checks below can read them.
update christmas_tree.photos set caption = 'one' where id = 'c0000000-0000-4000-a000-000000000001';
update christmas_tree.photos set caption = 'two' where id = 'c0000000-0000-4000-a000-000000000002';

select tests.throws('A cannot change tree_id', $$update christmas_tree.photos set tree_id = tree_id$$, 'permission denied');
select tests.throws('A cannot change thumb_path', $$update christmas_tree.photos set thumb_path = 'x'$$, 'permission denied');
select tests.throws('A cannot change full_path', $$update christmas_tree.photos set full_path = 'x'$$, 'permission denied');
select tests.throws('A cannot change taken_on', $$update christmas_tree.photos set taken_on = current_date$$, 'permission denied');
select tests.throws('A cannot change created_at', $$update christmas_tree.photos set created_at = now()$$, 'permission denied');

-- Reorder: photo_ids[1] goes to the top.
select tests.lives('A reorders the photos in one call',
  $$select christmas_tree.reorder_photos('a0000000-0000-4000-a000-000000000001',
      array['c0000000-0000-4000-a000-000000000003', 'c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000002']::uuid[])$$);
select tests.ok('the visitor sees the new order', tests.visitor_order() = array['three', 'one', 'two']);

select tests.throws('reorder with a missing photo is rejected',
  $$select christmas_tree.reorder_photos('a0000000-0000-4000-a000-000000000001',
      array['c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000002']::uuid[])$$, '^invalid_photo_order$');
select tests.throws('reorder with a duplicate photo is rejected',
  $$select christmas_tree.reorder_photos('a0000000-0000-4000-a000-000000000001',
      array['c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000002']::uuid[])$$, '^invalid_photo_order$');
select tests.throws('reorder with a foreign photo id is rejected',
  $$select christmas_tree.reorder_photos('a0000000-0000-4000-a000-000000000001',
      array['c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000002', gen_random_uuid()]::uuid[])$$, '^invalid_photo_order$');
select tests.ok('a rejected reorder leaves the order unchanged', tests.visitor_order() = array['three', 'one', 'two']);

select tests.throws('two photos cannot share a position',
  $$update christmas_tree.photos set position = 1 where id = 'c0000000-0000-4000-a000-000000000002'; set constraints all immediate$$,
  'photos_tree_position_key');

:as_b
select tests.ok('B cannot see A''s photos', (select count(*) from christmas_tree.photos) = 0);
select tests.affects('B cannot edit A''s caption', $$update christmas_tree.photos set caption = 'pwned'$$, 0);
select tests.affects('B cannot delete A''s photos', $$delete from christmas_tree.photos$$, 0);
select tests.throws('B cannot reorder A''s tree',
  $$select christmas_tree.reorder_photos('a0000000-0000-4000-a000-000000000001',
      array['c0000000-0000-4000-a000-000000000001', 'c0000000-0000-4000-a000-000000000002', 'c0000000-0000-4000-a000-000000000003']::uuid[])$$, '^tree_not_found$');
select tests.ok('A''s order is unchanged after B''s attempts', tests.visitor_order() = array['three', 'one', 'two']);

:as_anon
select tests.throws('anon cannot update photos', $$update christmas_tree.photos set caption = 'x'$$, 'permission denied');
select tests.throws('anon cannot delete photos', $$delete from christmas_tree.photos$$, 'permission denied');

:as_a
select tests.affects('A deletes a photo', $$delete from christmas_tree.photos where id = 'c0000000-0000-4000-a000-000000000002'$$, 1);
select tests.ok('the visitor no longer sees the deleted photo', tests.visitor_order() = array['three', 'one']);

\ir _report.psql
