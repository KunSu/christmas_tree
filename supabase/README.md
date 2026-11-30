# Supabase: christmas_tree schema

The database half of the public version. Everything lives in schema `christmas_tree` of the MinionAI project and is exposed to the Data API (clients pass `db: { schema: 'christmas_tree' }`).

## Data API contract

| Call | Who | Returns / does |
|---|---|---|
| `rpc('get_tree', { slug })` | anon, authenticated | `null` if no such tree; `{ collapsed: true }` if collapsed; else `{ style, photos: [{ thumb_path, full_path, caption, signed_by, position }] }`, photos ordered by `position` (1 = top of the tree). |
| `rpc('create_tree', { name })` | authenticated | Creates a `classic` tree with a random 10-char slug and returns the row. Max 3 trees per owner, collapsed ones included. |
| `rpc('reorder_photos', { tree_id, photo_ids })` | owner | `photo_ids` must be exactly the tree's photos; `photo_ids[0]` becomes position 1. One transaction. |
| `from('trees').select()` | owner | Own trees only (including collapsed, for the restore button). |
| `from('trees').update({ name } / { deleted_at })` | owner | Only `name` and `deleted_at` are writable. `deleted_at = now` collapses, `null` restores. |
| `from('photos').insert({ tree_id, thumb_path, full_path, caption?, signed_by?, taken_on? })` | owner | Leave `position` out: the trigger appends the photo at the end. |
| `from('photos').update({ caption, signed_by, position })` / `.delete()` | owner | Use `reorder_photos` for reordering, since positions are unique per tree. |

Errors from rule checks come back with SQLSTATE `P0001` and one of these messages: `tree_limit`, `tree_photo_limit`, `tree_collapsed`, `site_photo_limit` (show “今年的树已经挂满啦”), `photo_path_outside_tree`, `photo_files_missing` (a path is not an object in the bucket yet, or no longer: upload both files first), `invalid_photo_order`, `tree_not_found`. A caption, signature or name that breaks its rule fails with `23514` and the constraint name (`photos_caption_check`, `photos_signed_by_check`, `trees_name_check`).

Caption rule (mirror it in the UI): 1–80 characters, at most 8 lines, only printable ASCII, newline, CJK unified ideographs (U+3400–4DBF, U+4E00–9FFF), CJK punctuation U+3000–3003, U+3008–3011, U+3014–301F, full-width punctuation U+FF01–FF0F, FF1A–FF20, FF3B–FF40, FF5B–FF5E, and – — ― ‘ ’ “ ” … ·. Signature: 1–20 characters, no control characters. Empty input should be sent as `null`, not `''`.

## Storage

Public bucket `christmas-tree`: 1 MB per file, `image/webp` only. Paths are `<tree_id>/<unguessable name>.webp` (the browser uses a random UUID; the import script uses a content hash); public URL is `${SUPABASE_URL}/storage/v1/object/public/christmas-tree/<path>`. Owners can upload into their own non-collapsed trees and delete from their own trees. There is no SELECT policy for visitors; owners have one on their own folders because Storage's `remove()` needs it.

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
