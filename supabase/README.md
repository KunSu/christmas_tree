# Supabase: christmas_tree schema

The database half of the public version. Everything lives in schema `christmas_tree` of the MinionAI project and is exposed to the Data API (clients pass `db: { schema: 'christmas_tree' }`).

## Data API contract

| Call | Who | Returns / does |
|---|---|---|
| `rpc('get_tree', { slug, pin? })` | anon, authenticated | `null` if no such tree; `{ collapsed: true }` if deleted (the wire name is from when Delete was called Collapse), whether or not it has a PIN; for a tree with a PIN (see below) `{ pin_required: true }` without the right `pin`; else `{ style, photos: [{ thumb_path, full_path, caption, signed_by, position }] }`, photos ordered by `position` (1 = top of the tree). `pin` is ignored on a tree without one. Volatile (it counts wrong PINs): call it by POST, as supabase-js does; a GET runs read-only, and there a tree with a PIN answers only `{ pin_required: true }`, whatever `pin` says. |
| `rpc('set_tree_pin', { tree_id, pin })` | owner | Sets or changes the tree's PIN (exactly 4 ASCII digits, else `invalid_pin`), or removes it with `pin: null`. Not the caller's tree, or none: `tree_not_found`. Any change clears the wrong-try count and the lock. |
| `rpc('join_wishlist', { first_name, last_name, email, country })` | anon, authenticated | Adds a person to the wish list (see below) and returns nothing. Throttled: `wishlist_busy` / `wishlist_full` (see below). `country` is a two-capital-letter ISO 3166-1 code (the site's list of names is `src/lib/countries.ts`); null is `country_required`. An email already on the list (compared ignoring case) is not an error and changes nothing, so the answer never shows who is on it. |
| `rpc('create_tree', { name })` | authenticated | Creates a `classic` tree with a random 10-char slug and returns the row. Max 3 trees per owner in all, counting the deleted ones still in their 30 days (a tree past them, waiting for the cron, or one claimed for removal does not count); else `tree_limit`. |
| `rpc('reorder_photos', { tree_id, photo_ids })` | owner | `photo_ids` must be exactly the tree's photos; `photo_ids[0]` becomes position 1. One transaction. |
| `from('trees').select(<columns>)` | owner | Own trees only (including deleted ones, for the restore button). Name the columns: only `id, owner_id, slug, name, style, created_at, deleted_at, has_pin` are granted, so `select('*')` is refused (`42501`). `pin_hash`, `pin_failed_count` and `pin_locked_until` are for the database alone. |
| `from('trees').update({ name } / { deleted_at })` | owner | Only `name` and `deleted_at` are writable. Any non-null `deleted_at` deletes the tree and is stored as the database's `now()`; the date of a deleted tree cannot be moved. `null` restores it (a restore adds no tree, so there is no count), refused with `tree_expired` once it was deleted more than 30 days ago and with `tree_purging` once the daily removal has claimed it. |
| `rpc('claim_own_tree', { tree_id })` | authenticated | The first step of Delete permanently. Claims the caller's own tree (`purge_claimed_at`, and `deleted_at` if it was not deleted) and returns its id; for a tree that is not theirs, or none, it returns null and changes nothing. The server then removes the files and the row with the secret key (see below). |
| `rpc('claim_expired_trees')` | service_role | Marks every tree deleted more than 30 days ago (by the database's `now()`) as claimed (`purge_claimed_at`, which owners can neither read nor write) and returns their ids, including ones an earlier run claimed. A claimed tree cannot be restored. |
| `rpc('dashboard_sizes')` | service_role | Returns one row `{ db_bytes, storage_bytes }`: `pg_database_size(current_database())` and the sum of every Storage object's `metadata->>'size'` (bucket and owner make no difference, there being only the one bucket). For the dashboard's capacity section; revoked from `anon` and `authenticated`. |
| `rpc('log_event', { p_events, p_context })` | service_role | Stores a batch of Events (see "Events" below) and answers `{ ok: true, accepted }` or `{ ok: false, reason: 'server_busy' \| 'too_frequent', retry_after }`. Called only by the server (`/api/sync`, the sign-in callback, the daily job, `onRequestError`). |
| `rpc('events_summary')` | service_role | Per Event name: the count in the last 7 days and the time of the last one (test and bot Events left out); the turned-away counts per LA day and reason; the Events table's size. For the dashboard's 记录接入 screen. |
| `rpc('dashboard_landing', { p_today, p_internal_ids })` | service_role | The Dashboard's landing group, counted by the shared rules (see "Dashboard reading functions"): signed-out landing visitors with signed-in visitors and page views, sign-in clicks top and bottom, the sign-in click-through rate, for today, the last 7 days and since recording started, plus the signed-out visitors' 365-day series. |
| `rpc('purge_old_events')` | service_role | Removes Events and turned-away counts older than 400 days, and spent rate windows; returns the counts. Called by the daily job in Production only. |
| `from('photos').insert({ tree_id, thumb_path, full_path, caption?, signed_by?, taken_on? })` | owner | Leave `position` out: the trigger appends the photo at the end. |
| `from('photos').update({ caption, signed_by, position })` / `.delete()` | owner | Use `reorder_photos` for reordering, since positions are unique per tree. |

Errors from rule checks come back with SQLSTATE `P0001` and one of these messages: `invalid_pin` (set_tree_pin: not 4 digits), `tree_limit` (create with 3 trees already, deleted ones in their 30 days included), `tree_expired` (restore after 30 days), `tree_purging` (restore of a tree the daily removal has claimed), `tree_photo_limit`, `tree_collapsed` (the tree is deleted), `site_photo_limit` (show “今年的树已经挂满啦”), `photo_path_outside_tree`, `photo_files_missing` (a path is not an object in the bucket yet, or no longer: upload both files first), `invalid_photo_order`, `tree_not_found`, `country_required`, `wishlist_busy` (20 joins in the last minute, site-wide), `wishlist_full` (10 000 rows). A caption, signature or name that breaks its rule fails with `23514` and the constraint name (`photos_caption_check`, `photos_signed_by_check`, `trees_name_check`).

Caption rule (mirror it in the UI): 1–80 characters, at most 8 lines, only printable ASCII, newline, CJK unified ideographs (U+3400–4DBF, U+4E00–9FFF), CJK punctuation U+3000–3003, U+3008–3011, U+3014–301F, full-width punctuation U+FF01–FF0F, FF1A–FF20, FF3B–FF40, FF5B–FF5E, and – — ― ‘ ’ “ ” … ·. Signature: 1–20 characters, no control characters. Empty input should be sent as `null`, not `''`.

## PIN

A tree may have a 4-digit PIN, stored as a bcrypt hash (`pgcrypto`'s `crypt` with `gen_salt('bf')`) in `trees.pin_hash`; `has_pin` is generated from it. For such a tree `get_tree` answers:

| Situation | Answer | Counted |
|---|---|---|
| Read-only transaction (a GET) | `{ pin_required: true }`; the `pin` is not checked | no |
| Locked (`pin_locked_until` in the future) | `{ pin_required: true, locked_until }`; the `pin` is not checked | no |
| No `pin` | `{ pin_required: true }` | no |
| Wrong `pin` | `{ pin_required: true, wrong: true }`, plus `locked_until` when this try locks it | yes |
| Right `pin` | the tree, as without a PIN | a lock that ran out is cleared; the count stays |

Every 5th wrong try locks the tree: 1 minute, then 2, 4, 8 … minutes with each five more, at most 1 day. A right PIN between them does not start the count over (else anyone who knows the PIN would bring a guesser back to 1 minute); only `set_tree_pin` does. The site keeps a right PIN in the httpOnly cookie `tree_pin_<slug>` (path `/`, 30 days, `Secure` on https, `SameSite=Lax`) on whichever host the visitor is on, and sends it with `get_tree` on the server. The Owner's own pages read the tree through RLS and never ask for it. Photo files stay public URLs: a PIN keeps their paths from visitors, not the files from someone who already has a link.

## Wish list

For visitors outside the US, where the site is not open yet. `christmas_tree.wishlist` has `id`, `first_name` and `last_name` (1–50 characters, no control characters), `email` (a plain `x@y.z` shape, at most 254 characters, unique ignoring case), `country` (two capital letters, `wishlist_country_check`; null only on rows from before the column existed, new submissions need it) and `created_at`. Row level security is on with no policy and `anon` and `authenticated` have no privilege on the table, so nothing reads, updates or deletes it through the Data API; the only way in is `join_wishlist` (security definer, values trimmed, conflict on `lower(email)` does nothing). Input that breaks a rule fails with `23514` and `wishlist_first_name_check`, `wishlist_last_name_check`, `wishlist_email_check` or `wishlist_country_check`. Only `service_role` (the secret key, server side and the E2E tests) can select and delete, to send the one "we are open" mail and to remove a person on request. `join_wishlist` is throttled for the whole site before it writes: `wishlist_busy` once 20 rows were created in the last minute, `wishlist_full` once the table holds 10 000 rows (both `P0001`; a repeated email is refused the same way, so the answer still shows nothing; the form says "Please try again in a minute" for either). The form's hidden honeypot field is checked in the browser only: a filled one never calls the RPC.

## Events

What the site records about itself (spec: `docs/specs/dashboard-events.md`). `christmas_tree.events` holds every Event; `events_turned_away` counts the ones the limits refused, per LA day and reason; `events_rate` holds the limits' counting windows. RLS is on with no policy and no role but the functions' owner has a privilege on them. Writes go only through `log_event` (service_role) and four triggers:

- **Names.** A fixed list of 19 names with fixed property keys and values, checked in `log_event`; anything else is dropped. `server_error`'s `route` is one of the four recorded templates or `other` (any other route, never its path). Browser names and server names (`auth_result`, `cron_run`, `server_error`) are accepted only from their own source; the trigger names (`tree_created`, `photo_added`, `tree_deleted` with `mode` soft / permanent / purge / account, `tree_restored`) only from the triggers on `trees` and `photos`, which never block the Owner's action.
- **Limits.** The whole batch in or out: site-wide 5 000 a minute and 200 000 an LA day (`server_busy`), then 120 a minute per Visitor ID for browser batches (`too_frequent`). Trigger Events are outside the limits.
- **A Tree's views.** `tree_view` and `pin_result` arrive with a slug; `log_event` turns it into the Tree id and drops it, stores no Visitor ID but `tree_visitor` = HMAC-SHA256(key, Visitor ID ‖ Tree id) with a key generated in the database and kept in Vault (`christmas_tree_events_tree_visitor_key`, read only inside the functions), cuts the time to the hour, sets `by_owner`, and answers an unknown slug exactly like a known one. At an ok sign-in, `_event_after_sign_in` marks that browser's earlier views of the user's own Trees `by_owner`, and for an Internal account its earlier Events `is_internal`.
- **Kept** 400 days (`purge_old_events`, daily job).

Until a migration is applied, the SQL tests run it inside their transaction through `tests/_pending.psql`; remove its line once applied.

## Dashboard reading functions

The Dashboard's Event-based numbers are counted in the database, one function per Dashboard group (`dashboard_landing`, then demo, funnel, health, growth), each `security definer` with `search_path = ''`, revoked from public, anon and authenticated and granted to service_role only, taking `(p_today date, p_internal_ids uuid[])` (the LA day the server considers today, and the Dashboard allowlist) and returning one jsonb document. They share the rules in `migrations/20261210000000_christmas_tree_dashboard_counted.sql`, callable only from inside them:

- `_dashboard_events(p_internal_ids, p_names, p_since)`: the counted Events of those names from LA day `p_since` on, each with its LA `day`. No test, bot or internal Events, browser and server ones from Production only, none by an Internal, test or imported-Tree account, none on a Tree such an account owns (read from the Tree, or from a hard-deleted Tree's `tree_created` or `tree_deleted` Event). Add metric-specific filters (page, domain, props) on top; never repeat these.
- `_dashboard_recording_start()`: the first LA day with a non-test Event (2026-12-10 while there is none). Every document carries it as `recording_start`; window `launch` starts there.
- `_dashboard_windows(p_today, start)`: rows `(key, from_day)` for `today`, `7d`, `launch`. Aggregate per row and `jsonb_object_agg(w.key, …)`, so every windowed value is `{"today": …, "7d": …, "launch": …}`.
- `_dashboard_series(p_today, start, {day: count})`: 365 days ending today as `[{day, count}]`, `count` null before recording started, 0 on a recorded day without any.

How to add one (copy `dashboard_landing`, its test `tests/22_dashboard_landing.sql` and its TypeScript):

1. A migration with the function, appended to `tests/_pending.psql`, and a rolled-back test file seeding Events for a fixed `p_today`: every metric rule, the windows, the series, privileges and the document's exact keys.
2. `src/dashboard/types.ts`: the document's type, key for key (snake_case), and its key in `ReadingResults`.
3. `src/dashboard/readings.ts`: its function name in `READING_FUNCTIONS` and its shape check in `READING_CHECKS` (`shape`, `windowed`, `isSeries`; the compiler asks for every key). The loader then reads it in parallel with the rest, in three states (ok, missing, error), and the test-only fetch hook answers it.
4. `src/dashboard/debug.ts`: its part of `debugReadings`, from its own `streamFor(today, '<group>')`, counted the way the function counts, with `debugRecordingStart`, `perWindow` and `seriesOf`.
5. `src/dashboard/metrics.ts`: its view via `readableOf`, so a missing or failed function shows its own cards unreadable (`MetricCard`'s `unreadable`), never 0; the screen labels windows with `eventWindowLabel` and draws series with `DailyChart` (`beforeLabel="未记录"`).
6. Its catalog entries move to 已有数据 (`dataState: 'ready'`, no `waitsFor`); E2E checks the screen shows the generator's numbers both in Debug mode and through the hook (`failingReadings` makes it fail).

## Storage

Public bucket `christmas-tree`: 1 MB per file, `image/webp` only. Paths are `<tree_id>/<unguessable name>.webp` (the browser uses a random UUID; the import script uses a content hash); public URL is `${SUPABASE_URL}/storage/v1/object/public/christmas-tree/<path>`. Owners can upload into their own trees that are not deleted, and delete from their own trees. There is no SELECT policy for visitors; owners have one on their own folders because Storage's `remove()` needs it.

## Deleted trees: 30 days, then gone

A deleted tree is kept for 30 days from its `deleted_at`. The daily Vercel Cron (`/api/cron/keepalive`, after its keep-alive query) then removes them with the secret key (`SUPABASE_SECRET_KEY`, server only, never `NEXT_PUBLIC_`): first `claim_expired_trees` marks every tree whose `deleted_at` is older than 30 days by the database's clock (Vercel's clock plays no part), so none of them can be restored any more; then, for each claimed tree only, all of its Storage objects go through the Storage API, then the row, deleted only while it is claimed, which takes its photos with it (`on delete cascade`). A tree whose files would not all go keeps its row, still claimed, for the next day. Failures are logged and never change the keep-alive answer. The code is `src/server/purgeDeletedTrees.ts`, tested with an in-memory store in `e2e/purge.unit.spec.ts`; the claim's 30 days are tested in `supabase/tests/09_delete_keeps_30_days.sql`.

Delete permanently does the same for one tree at once, by its owner. The server action `deleteTreeForever` (`src/tree/deleteNowAction.ts`, flow in `src/server/deleteTreeNow.ts`) first calls `claim_own_tree` with the owner's own session, so the database decides whether the tree is theirs. Only for a tree that came back claimed does it use the secret key: every Storage object under `<tree id>/`, then the row (only while claimed), which takes its photos with it. The tree stops counting toward the 3 at the claim. If the files would not all go, the row stays claimed and hidden, and the owner can try again from Your trees. Tested in `supabase/tests/13_delete_now.sql` (only the owner can claim) and `e2e/delete-now.unit.spec.ts` (the flow).

## Migrations and tests

- `supabase db push --remote` applies `migrations/`. Never run `supabase config push` (it would overwrite the Auth settings).
- `supabase/tests/run.sh` runs the SQL tests against the linked project as anon, user A and user B. Each file is one transaction ending in `ROLLBACK`; no data stays behind and no Storage file is touched. The 1500-photo site limit is intentionally not tested.
- Import of the minnie, rose and demo trees: `node scripts/import-trees.mjs --work <scratch dir outside the repo>` (details in the file header). It needs `SUPABASE_SECRET_KEY` and `OWNER_EMAIL` in `.env.local`, macOS `sips` and `cwebp`, and is safe to rerun.

## Image parameters

Shared by the import script; the browser upload should match them.

| | Long edge | Encoder |
|---|---|---|
| Full | 1600 px (never upscaled) | WebP q90, `-m 6 -sharp_yuv -metadata none`; lowered in steps of 5 only if a file would exceed 1 MB |
| Thumb | 400 px | WebP q85, same flags |

Before encoding, images are converted to sRGB and EXIF orientation is applied to the pixels; the WebP files carry no EXIF or ICC data. At q90 a 500 px crop of the full image is indistinguishable from the lossless resize (SSIM about 0.98).
