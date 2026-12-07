-- "Delete permanently": claim_own_tree claims the caller's own tree and no
-- one else's. The files and the row go after that with the secret key; here
-- the row delete is done as the admin role, as the server does.
begin;
\ir _helpers.psql

:as_a
select tests.lives('A creates three trees',
  $$select christmas_tree.create_tree('Mom'), christmas_tree.create_tree('Dad'), christmas_tree.create_tree('Sis')$$);
:as_admin
select id as mom_id from christmas_tree.trees where name = 'Mom' and owner_id = :user_a \gset
select id as dad_id from christmas_tree.trees where name = 'Dad' and owner_id = :user_a \gset
select slug as mom_slug from christmas_tree.trees where name = 'Mom' and owner_id = :user_a \gset
select tests.add_files(:'mom_id' || '/t.webp', :'mom_id' || '/f.webp');
insert into christmas_tree.photos (tree_id, thumb_path, full_path) values (:'mom_id', :'mom_id' || '/t.webp', :'mom_id' || '/f.webp');

:as_anon
select tests.throws('a visitor cannot claim', $$select christmas_tree.claim_own_tree('$$ || :'mom_id' || $$')$$, 'permission denied');

:as_b
select tests.ok('B claiming A''s tree gets nothing back', christmas_tree.claim_own_tree(:'mom_id') is null);
select tests.ok('B claiming an id that does not exist gets nothing back',
  christmas_tree.claim_own_tree('00000000-0000-4000-a000-000000000000') is null);
:as_admin
select tests.ok('A''s tree is untouched by B''s try',
  (select purge_claimed_at is null and deleted_at is null from christmas_tree.trees where id = :'mom_id'));

:as_a
select tests.ok('A claiming own tree gets its id back', christmas_tree.claim_own_tree(:'mom_id') = :'mom_id');
:as_admin
select tests.ok('the tree is claimed and deleted, with the database''s clock',
  (select purge_claimed_at = now() and deleted_at = now() from christmas_tree.trees where id = :'mom_id'));
select tests.ok('Dad is not touched',
  (select purge_claimed_at is null and deleted_at is null from christmas_tree.trees where id = :'dad_id'));

:as_anon
select tests.ok('visitors see it as gone', christmas_tree.get_tree(:'mom_slug') = '{"collapsed": true}'::jsonb);

:as_a
select tests.throws('a claimed tree cannot be restored: tree_purging',
  $$update christmas_tree.trees set deleted_at = null where name = 'Mom'$$, '^tree_purging$');
select tests.ok('claiming it again is allowed and returns the id', christmas_tree.claim_own_tree(:'mom_id') = :'mom_id');
select tests.lives('a claimed tree no longer takes a place: Mom is not counted, so A can create one', $$select christmas_tree.create_tree('Bro')$$);
select tests.throws('and the 4th is refused', $$select christmas_tree.create_tree('Kid')$$, '^tree_limit$');

-- Dad, never deleted: claiming also deletes it.
select tests.ok('A claims Dad, which was not deleted', christmas_tree.claim_own_tree(:'dad_id') = :'dad_id');
:as_admin
select tests.ok('Dad is now deleted and claimed',
  (select deleted_at is not null and purge_claimed_at is not null from christmas_tree.trees where id = :'dad_id'));

-- What the server does with the secret key, only for an id the claim returned.
select tests.affects('the row delete takes the claimed tree', $$delete from christmas_tree.trees where id = '$$ || :'mom_id' || $$' and purge_claimed_at is not null$$, 1);
select tests.ok('its photos went with it', (select count(*) = 0 from christmas_tree.photos where tree_id = :'mom_id'));

:as_a
select tests.ok('A has Sis, Dad (claimed) and Bro left', (select array_agg(name order by name) from christmas_tree.trees) = array['Bro', 'Dad', 'Sis']);

\ir _report.psql
