-- Ticket 02 (and 06/07): caption and signature rules are enforced by the database.
begin;
\ir _helpers.psql

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values
  ('a0000000-0000-4000-a000-000000000001', :user_a, 'testcaptions', 'Captions');

-- Builds the insert A would send for one photo with this caption / signature,
-- after putting both its files in Storage.
create function tests.photo_sql(caption text, signed_by text default null)
returns text language plpgsql as $$
declare
  t_path text := 'a0000000-0000-4000-a000-000000000001/' || gen_random_uuid() || '.webp';
  f_path text := 'a0000000-0000-4000-a000-000000000001/' || gen_random_uuid() || '.webp';
begin
  perform tests.add_files(t_path, f_path);
  return format(
    'insert into christmas_tree.photos (tree_id, thumb_path, full_path, caption, signed_by) values (%L, %L, %L, %L, %L)',
    'a0000000-0000-4000-a000-000000000001', t_path, f_path, caption, signed_by);
end $$;

:as_a
-- Accepted
select tests.lives('caption and signature may both be empty (null)', tests.photo_sql(null, null));
select tests.lives('1-character caption is accepted', tests.photo_sql('a'));
select tests.lives('80 Chinese characters are accepted (one hanzi counts as 1)', tests.photo_sql(repeat('好', 80)));
select tests.lives('8 lines are accepted', tests.photo_sql(E'1\n2\n3\n4\n5\n6\n7\n8'));
select tests.lives('Chinese punctuation is accepted: ，。、！？“”《》…', tests.photo_sql('你好，世界。春、夏！真的？“娃娃”《书》…'));
select tests.lives('English punctuation is accepted', tests.photo_sql($$Bob's hat (2023) - 100% fun! "Yes": ok; a/b?$$));
select tests.lives('hand-signed multi-line caption is accepted as is', tests.photo_sql(E'第一行\n第二行 with baby\n第三行！！\n  -- Robin'));
select tests.lives('inline-signed caption is accepted as is', tests.photo_sql('祝你圣诞快乐 from the kids -- Casey'));
select tests.lives('20-character signature is accepted', tests.photo_sql('hi', repeat('签', 20)));

-- Rejected
select tests.throws('empty-string caption is rejected', tests.photo_sql(''), 'photos_caption_check');
select tests.throws('81-character caption is rejected', tests.photo_sql(repeat('好', 81)), 'photos_caption_check');
select tests.throws('9 lines are rejected', tests.photo_sql(E'1\n2\n3\n4\n5\n6\n7\n8\n9'), 'photos_caption_check');
select tests.throws('emoji is rejected', tests.photo_sql('圣诞快乐🎄'), 'photos_caption_check');
select tests.throws('emoji with variation selector is rejected', tests.photo_sql('love ❤️'), 'photos_caption_check');
select tests.throws('hiragana is rejected', tests.photo_sql('ありがとう'), 'photos_caption_check');
select tests.throws('katakana is rejected', tests.photo_sql('メリークリスマス'), 'photos_caption_check');
select tests.throws('hangul is rejected', tests.photo_sql('메리 크리스마스'), 'photos_caption_check');
select tests.throws('tab / control characters are rejected', tests.photo_sql(E'a\tb'), 'photos_caption_check');
select tests.throws('empty-string signature is rejected', tests.photo_sql('hi', ''), 'photos_signed_by_check');
select tests.throws('21-character signature is rejected', tests.photo_sql('hi', repeat('签', 21)), 'photos_signed_by_check');

-- The same rules hold on update.
select tests.throws('update to an emoji caption is rejected',
  $$update christmas_tree.photos set caption = '🎅' where caption = 'a'$$, 'photos_caption_check');
select tests.throws('update to a 21-character signature is rejected',
  $$update christmas_tree.photos set signed_by = repeat('x', 21) where caption = 'a'$$, 'photos_signed_by_check');

\ir _report.psql
