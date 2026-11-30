# Progress: public version (feat/0002-public)

## Status

Tickets 01–08 are done and on `feat/0002-public`. 132 tests pass. A preview deployment passed a smoke test. Pre-merge cleanup (ticket 09) is done: private photos removed from the repo, GitHub Pages turned into a redirect site, docs and PR media prepared. Not yet done: PR, review, `vercel --prod`, domain checks (all by the orchestrator / Kun).

## Decisions

- Data lives in Supabase (schema `christmas_tree`); anonymous visitors only reach it through the RPC `get_tree(slug)`.
- Limits: 3 Trees per Owner, 20 photos per Tree, 1500 photos site-wide, Note up to 80 characters and 8 lines.
- Photos are compressed to WebP in the browser (full 1600 px, thumbnail 400 px, EXIF removed).
- Deploys only through the Vercel CLI; GitHub pushes never deploy. Preview first, `--prod` after the full E2E passes.
- The family tree (`/t/minnie`) and Rose tree (`/t/rose`) are imported into the database and no longer in the repo. Their photos stay out of this public repo; test fixtures use made-up text and generated images.
- Old addresses: `christmastree-rose.vercel.app` redirects with a 301; `kunsu.github.io/christmas_tree/` becomes a static redirect page (GitHub Pages cannot send a real 301).

## Changes

- Fixture photos and messages replaced by generated test images and sample text; back-text test checks three representative shapes.
- `public/assets/photos/` and `src/data/photoGallery.json` deleted.
- `.github/workflows/deploy.yml` now publishes `redirect/` only, on push to `master`.
- Added `GLOSSARY.md`, `docs/progress.md`, `docs/learning.md`.

## Next

1. Open the PR (`feat/0002-public` → `master`, Squash and merge); tag `master` as `v1-github-pages` first.
2. Two reviews, then Kun's check of the local-only family/Rose recordings.
3. `vercel --prod`, then check the three domains and the old-domain redirects.
4. Later: decide whether to rewrite git history to drop the family photos (they remain in history).
