# Progress: public version (feat/0002-public)

## Status

Tickets 01–08 are done and on `feat/0002-public`. 132 tests pass. A preview deployment passed a smoke test. Pre-merge cleanup (ticket 09) is done: private photos removed from the repo, GitHub Pages turned into a redirect site, docs and PR media prepared. Not yet done: PR, review, `vercel --prod`, domain checks (all by the orchestrator / Kun).

## Decisions

- Data lives in Supabase (schema `christmas_tree`); anonymous visitors only reach it through the RPC `get_tree(slug)`.
- Limits: 3 Trees per Owner (Deleted ones in their 30 days count; migration `20261207040000`), 20 photos per Tree, 1500 photos site-wide, Note up to 80 characters and 8 lines.
- Deleting a Tree (formerly "Collapse") keeps it 30 days: Visitors see "This tree is no longer here", the Owner can restore it from Your trees unless the 30 days are over (`tree_expired`); a Deleted Tree still takes one of the 3 places, so a restore needs no room. The daily cron then removes its Storage files and its row with `SUPABASE_SECRET_KEY` (server only); failures are logged and the keep-alive still answers 200. Migration `20261206200000`.
- Photos are compressed to WebP in the browser (full 1600 px, thumbnail 400 px, EXIF removed).
- Deploys only through the Vercel CLI; GitHub pushes never deploy. Preview first, `--prod` after the full E2E passes.
- The family tree (`/t/minnie`) and Rose tree (`/t/rose`) are imported into the database and no longer in the repo. Their photos stay out of this public repo; test fixtures use made-up text and generated images.
- Photo credits removed (2026-12-07): the live demo tree now holds the owner's own photos, so the Photo credits button, its dialog (`PhotoCredits`) and the Wikimedia author list (`demoCredits`) are gone from the landing page and `/t/demo`; `DEMO_SLUG` moved to `src/tree/demo.ts`.
- Dedicated domains and the old domain are not in the repo (the repo is public): the proxy reads them from server-side environment variables (`TREE_HOSTS`, `LEGACY_HOSTS`, `LEGACY_REDIRECT_TARGET`, see Next). A variable that is not set, or cannot be read (bad JSON, not a URL: logged once), means the proxy does nothing for it.
- Old addresses: the old Vercel domain redirects with a 301; `kunsu.github.io/christmas_tree/` becomes a static redirect page that goes to `/legacy` on the main domain (GitHub Pages cannot send a real 301), and the proxy sends `/legacy` on to `LEGACY_REDIRECT_TARGET` (to `/` when it is not set).

## Changes

- Fixture photos and messages replaced by generated test images and sample text; back-text test checks three representative shapes.
- `public/assets/photos/` and `src/data/photoGallery.json` deleted.
- `.github/workflows/deploy.yml` now publishes `redirect/` only, on push to `master`.
- Added `GLOSSARY.md`, `docs/progress.md`, `docs/learning.md`.

- Preview feedback (2026-12-06): Photo credits moved to the bottom centre of the landing page; no Memories button on the landing tree; Collapse renamed Delete everywhere, with the 30-day rule above; the owner's drawer starts closed and opens on Edit (a pill on the phone sheet, a tab on a computer, whose squashed look came from Tailwind's logical `py` under `writing-mode`); Save works on a photo with no note and Discard is always there, both close the editor; page titles ("MinionAI Christmas Tree", "Merry Christmas" for visitors, "For <name>" for the Owner, "<Page> · MinionAI Christmas Tree" elsewhere).

- Tree PIN (spec item 13, 2026-12-06): an Owner can set, change or remove a 4-digit PIN in the drawer (typed twice). Visitors of such a Tree get only a PIN page (no scene, photos, video or tree fonts) until they type it; the right PIN is kept in an httpOnly cookie `tree_pin_<slug>` for 30 days, per host, so the dedicated domains work too. Five wrong tries lock the Tree for 1 minute, doubling every five more (at most a day). Owners never need it; "Your trees" shows a lock and Copy link says "Share the PIN separately". Database: migration `20261206210000` (`pin_hash` bcrypt, `has_pin`, `set_tree_pin`, `get_tree(slug, pin)`; owners now read named columns only). `/privacy`, GLOSSARY and `supabase/README.md` describe it.

- Wish list (spec item 14, 2026-12-06): a short notice (US only for now) and a "Join the wish list" button sit above step 1 on the landing page for every visitor, with no region check and no sign-in gate; the button opens a dialog with the form (first name, last name, email and a country picked from a built-in ISO 3166-1 list). The whole landing page starts under a full-screen loading screen that goes when the page and the 3D tree have loaded (after 15 s at the latest). Joining calls the RPC `join_wishlist`; a repeated email also shows the thanks, a failure says to try again, and a filled hidden honeypot shows the thanks without calling anything. Table `christmas_tree.wishlist` is closed to `anon` and `authenticated` (migrations `20261206220000`, `20261206230000` fixes an ambiguous `email` in `join_wishlist`, `20261206240000` adds `country` and the 4-argument `join_wishlist`). `/privacy`, GLOSSARY and `supabase/README.md` describe it.
- Three trees in all, and Delete permanently (2026-12-07): an Owner has at most 3 Trees counting the Deleted ones in their 30 days (this replaces "3 not deleted + 6 in all"); a restore needs no room. The delete box offers Delete (kept 30 days) and Delete permanently (one confirmation, the box itself; removes the Tree, its files and photos at once and frees the place); a Deleted Tree in Your trees has Restore and Delete permanently (one confirmation). The server action `deleteTreeForever` asks the database to claim the Tree with the Owner's own session (`claim_own_tree`), and only then uses the secret key for the files and the row. The wish list notice now reads "…If you'd like to try it outside of the US, join the wish list." Migration `20261207040000`, not yet pushed.
- iPhone feedback (2026-12-07): the PIN page says "Enter the 4-digit PIN to open this tree." and the drawer's box is "New 4-digit PIN". A visitor's tree is one dynamic-viewport screen (`h-dvh`, body `100dvh`): with `100vh` an iPhone's page was taller than what the browser shows, so the tree sat low (under "Make your own tree") and, once the PIN page's keyboard had scrolled it, stayed scrolled with the heading and Memories cut off; the PIN page also scrolls back to the top when it goes. The music button shows without waiting for the music to load (Safari on an iPhone loads none before a tap, so the button never appeared there). "Make your own tree" is on the Demo tree only, bottom-left with Photo credits under it, clear of the tree and the music button; the family, Rose, PIN and every Owner's Tree have none. Not-found and deleted pages keep it.

## Next

0. Set `TREE_HOSTS` (JSON, host → tree slug, e.g. `{"host-a.example":"slugA"}`), `LEGACY_HOSTS` (comma-separated old hosts) and `LEGACY_REDIRECT_TARGET` (absolute URL the old hosts and `/legacy` go to) in the Vercel project's server environment (Production; Preview only if wanted) before the next deploy. Until they are set the dedicated domains show the landing page and the old domain does not redirect. The values stay out of the repo.
0. Apply migration `20261207040000` (3 trees in all, `claim_own_tree`) with `supabase db push --remote` before the next deploy: the new code calls `claim_own_tree`.
0. Apply migrations `20261206220000` to `20261206240000` (wish list) with `supabase db push --remote` before the next deploy: the landing page calls `join_wishlist`.
0. Apply migration `20261206210000` (tree PIN) with `supabase db push --remote` before the next deploy: the new code reads `has_pin`, which the old schema does not have.
0. Add `SUPABASE_SECRET_KEY` to the Vercel project's server environment (Production and Preview) before the next deploy; until then the cron logs "purge … skipped" and only keeps Supabase awake.

1. Open the PR (`feat/0002-public` → `master`, Squash and merge); tag `master` as `v1-github-pages` first.
2. Two reviews, then Kun's check of the local-only family/Rose recordings.
3. `vercel --prod`, then check the main and dedicated domains and the old-domain redirects.
4. Later: decide whether to rewrite git history to drop the family photos (they remain in history).
