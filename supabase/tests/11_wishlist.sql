-- The wish list: anyone can join through join_wishlist and nobody can read,
-- change or delete the table. A repeated email is silently accepted.
begin;
\ir _helpers.psql

:as_anon
select tests.lives('anon joins', $$select christmas_tree.join_wishlist('Ada', 'Lovelace', 'Ada@Example.test', 'GB')$$);
:as_a
select tests.lives('a signed-in user joins', $$select christmas_tree.join_wishlist('Grace', 'Hopper', 'grace@example.test', 'US')$$);

-- Nobody reads or changes the table through the Data API roles.
:as_anon
select tests.throws('anon cannot select', $$select * from christmas_tree.wishlist$$, 'permission denied');
select tests.throws('anon cannot update', $$update christmas_tree.wishlist set first_name = 'x'$$, 'permission denied');
select tests.throws('anon cannot delete', $$delete from christmas_tree.wishlist$$, 'permission denied');
select tests.throws('anon cannot insert directly',
  $$insert into christmas_tree.wishlist (first_name, last_name, email, country) values ('a', 'b', 'a@b.co', 'US')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot select', $$select * from christmas_tree.wishlist$$, 'permission denied');
select tests.throws('authenticated cannot count', $$select count(*) from christmas_tree.wishlist$$, 'permission denied');
select tests.throws('authenticated cannot select the country', $$select country from christmas_tree.wishlist$$, 'permission denied');
select tests.throws('authenticated cannot update', $$update christmas_tree.wishlist set first_name = 'x'$$, 'permission denied');
select tests.throws('authenticated cannot delete', $$delete from christmas_tree.wishlist$$, 'permission denied');
select tests.throws('authenticated cannot insert directly',
  $$insert into christmas_tree.wishlist (first_name, last_name, email, country) values ('a', 'b', 'a@b.co', 'US')$$, 'permission denied');
select tests.throws('the old 3-argument join_wishlist is gone',
  $$select christmas_tree.join_wishlist('F', 'L', 'old@example.test')$$, 'does not exist');

:as_admin
select tests.ok('both joins were stored',
  (select count(*) from christmas_tree.wishlist where email in ('Ada@Example.test', 'grace@example.test')) = 2);
select tests.ok('values are trimmed and kept as typed, with the country',
  (select first_name || '|' || last_name || '|' || country from christmas_tree.wishlist where lower(email) = 'ada@example.test') = 'Ada|Lovelace|GB');
select tests.ok('created_at is set by the database',
  (select created_at > now() - interval '1 minute' from christmas_tree.wishlist where lower(email) = 'ada@example.test'));
select tests.lives('a row from before the country column (null) is still allowed',
  $$insert into christmas_tree.wishlist (first_name, last_name, email) values ('Old', 'Row', 'old-row@example.test')$$);

-- A repeated email, in any case and with spaces around it, does nothing and says nothing.
:as_anon
select tests.lives('the same email again is not an error',
  $$select christmas_tree.join_wishlist('Other', 'Name', 'Ada@Example.test', 'FR')$$);
select tests.lives('the same email in other case, padded, is not an error',
  $$select christmas_tree.join_wishlist('Other', 'Name', '  ADA@example.TEST ', 'FR')$$);
:as_admin
select tests.ok('the first row is kept untouched',
  (select count(*) from christmas_tree.wishlist where lower(email) = 'ada@example.test') = 1
  and (select first_name || country from christmas_tree.wishlist where lower(email) = 'ada@example.test') = 'AdaGB');

-- Bad input is refused by the table's checks.
:as_anon
select tests.throws('empty first name', $$select christmas_tree.join_wishlist('', 'L', 'ok1@example.test', 'US')$$, 'wishlist_first_name_check');
select tests.throws('blank first name', $$select christmas_tree.join_wishlist('   ', 'L', 'ok2@example.test', 'US')$$, 'wishlist_first_name_check');
select tests.throws('51-character first name', $$select christmas_tree.join_wishlist(repeat('a', 51), 'L', 'ok3@example.test', 'US')$$, 'wishlist_first_name_check');
select tests.lives('50-character first name', $$select christmas_tree.join_wishlist(repeat('a', 50), 'L', 'ok4@example.test', 'US')$$);
select tests.throws('empty last name', $$select christmas_tree.join_wishlist('F', '', 'ok5@example.test', 'US')$$, 'wishlist_last_name_check');
select tests.throws('51-character last name', $$select christmas_tree.join_wishlist('F', repeat('a', 51), 'ok6@example.test', 'US')$$, 'wishlist_last_name_check');
select tests.throws('control character in a name', $$select christmas_tree.join_wishlist(E'A\x01B', 'L', 'ok7@example.test', 'US')$$, 'wishlist_first_name_check');
select tests.throws('null name', $$select christmas_tree.join_wishlist(null, 'L', 'ok8@example.test', 'US')$$, 'null value');
select tests.throws('null email', $$select christmas_tree.join_wishlist('F', 'L', null, 'US')$$, 'null value');
select tests.throws('empty email', $$select christmas_tree.join_wishlist('F', 'L', '', 'US')$$, 'wishlist_email_check');
select tests.throws('email without @', $$select christmas_tree.join_wishlist('F', 'L', 'nobody.example.test', 'US')$$, 'wishlist_email_check');
select tests.throws('email without a domain dot', $$select christmas_tree.join_wishlist('F', 'L', 'a@localhost', 'US')$$, 'wishlist_email_check');
select tests.throws('email with two @', $$select christmas_tree.join_wishlist('F', 'L', 'a@b@example.test', 'US')$$, 'wishlist_email_check');
select tests.throws('email with a space inside', $$select christmas_tree.join_wishlist('F', 'L', 'a b@example.test', 'US')$$, 'wishlist_email_check');
select tests.throws('email ending in a dot', $$select christmas_tree.join_wishlist('F', 'L', 'a@example.', 'US')$$, 'wishlist_email_check');
select tests.throws('email over 254 characters', $$select christmas_tree.join_wishlist('F', 'L', repeat('a', 250) || '@b.co', 'US')$$, 'wishlist_email_check');
select tests.lives('a plus address is fine', $$select christmas_tree.join_wishlist('F', 'L', 'a+tree@example.co.uk', 'US')$$);

-- The country is required and must be two capital letters.
select tests.throws('null country', $$select christmas_tree.join_wishlist('F', 'L', 'c1@example.test', null)$$, '^country_required$');
select tests.throws('empty country', $$select christmas_tree.join_wishlist('F', 'L', 'c2@example.test', '')$$, 'wishlist_country_check');
select tests.throws('lowercase country', $$select christmas_tree.join_wishlist('F', 'L', 'c3@example.test', 'us')$$, 'wishlist_country_check');
select tests.throws('one-letter country', $$select christmas_tree.join_wishlist('F', 'L', 'c4@example.test', 'U')$$, 'wishlist_country_check');
select tests.throws('three-letter country', $$select christmas_tree.join_wishlist('F', 'L', 'c5@example.test', 'USA')$$, 'wishlist_country_check');
select tests.throws('digits as a country', $$select christmas_tree.join_wishlist('F', 'L', 'c6@example.test', '12')$$, 'wishlist_country_check');
select tests.lives('a padded country is trimmed and accepted', $$select christmas_tree.join_wishlist('F', 'L', 'c7@example.test', ' DE ')$$);

:as_admin
select tests.ok('the padded country was stored trimmed',
  (select country from christmas_tree.wishlist where email = 'c7@example.test') = 'DE');
select tests.ok('refused input stored nothing',
  (select count(*) from christmas_tree.wishlist where email ~ '^ok[1-35-8]@|^nobody|^a@localhost|^a@b@|^a b@|^c[1-6]@') = 0);

-- Throttle, for the whole site: 20 new rows a minute, 10 000 in all.
-- Fill the last minute up to 19 rows (this file's own joins count too).
insert into christmas_tree.wishlist (first_name, last_name, email, country)
select 'Fill', 'Minute', 'fill-minute-' || i || '@example.test', 'US'
  from generate_series(1, 19 - (select count(*) from christmas_tree.wishlist where created_at > now() - interval '1 minute')) i;
:as_anon
select tests.lives('the 20th join of the minute goes in', $$select christmas_tree.join_wishlist('F', 'L', 'twentieth@example.test', 'US')$$);
select tests.throws('the 21st is refused with wishlist_busy', $$select christmas_tree.join_wishlist('F', 'L', 'busy@example.test', 'US')$$, '^wishlist_busy$');
select tests.throws('a repeated email is refused the same way (the answer says nothing)',
  $$select christmas_tree.join_wishlist('F', 'L', 'grace@example.test', 'US')$$, '^wishlist_busy$');
:as_admin
select tests.ok('the refused join stored nothing', not exists (select 1 from christmas_tree.wishlist where email = 'busy@example.test'));
update christmas_tree.wishlist set created_at = now() - interval '61 seconds' where created_at > now() - interval '1 minute';
:as_anon
select tests.lives('a minute later it takes joins again', $$select christmas_tree.join_wishlist('F', 'L', 'next-minute@example.test', 'US')$$);

-- Full: 10 000 rows in all, none of them recent.
:as_admin
insert into christmas_tree.wishlist (first_name, last_name, email, country, created_at)
select 'Fill', 'Total', 'fill-total-' || i || '@example.test', 'US', now() - interval '1 day'
  from generate_series(1, 9999 - (select count(*) from christmas_tree.wishlist)) i;
:as_anon
select tests.lives('the 10 000th row goes in', $$select christmas_tree.join_wishlist('F', 'L', 'last-place@example.test', 'US')$$);
select tests.throws('then it is refused with wishlist_full', $$select christmas_tree.join_wishlist('F', 'L', 'full@example.test', 'US')$$, '^wishlist_full$');
:as_admin
select tests.ok('the list stops at 10 000 rows', (select count(*) from christmas_tree.wishlist) = 10000);

\ir _report.psql
