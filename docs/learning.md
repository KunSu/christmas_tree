# Learning

- `vercel link` overwrites `.env.local`; back it up or re-pull env after linking.
- Deleting a Storage object needs a SELECT policy on that object as well as DELETE, or the delete silently removes nothing.
- Safari cannot encode WebP with `canvas.toBlob`; encode with a WASM encoder (`@jsquash/webp`) instead.
- Playwright's WebKit cannot simulate a touch drag; test drag-to-reorder on desktop Chromium and the touch path by other means.
- In Next 16 `middleware` is renamed: the file is `src/proxy.ts`.
- GitHub Pages cannot send a 301; use `meta refresh` + `location.replace` + `rel=canonical` + a visible link, and a `404.html` to cover every sub-path.
- Test-only code must be compiled out of production (`*.e2e.ts` only when `E2E_FIXTURES=1`); `check:prod-build` greps the build for leaked markers.
- Photos hung on the 3D tree sit at random spots, so tests must scan for a tappable photo rather than click fixed coordinates.
- Test runs that hit Supabase Storage public URLs burn egress; intercept them with Playwright routes and serve local images.
- More E2E workers is not faster: every tree page renders nonstop on the GPU, and past 4 Chromium workers on a 10-core Mac the whole run gets slower. Loading a tree alone takes about 2 s; the heavy files (fonts, HDR, video) barely matter locally.
- Inserting many photo rows in one statement holds the insert trigger's global advisory lock long enough to deadlock with other writers; insert test rows one per statement.
- `page.clock.install()` stops the landing loader's framer-motion fade from finishing, so the loader stays on screen; time the loader in real time, and check it right after the page's `load` event and `document.fonts.ready`, not at first paint, before the CSS is in.
- Next loads one instrumentation file: with both `src/instrumentation.ts` and `src/instrumentation.e2e.ts`, the fixture build (`e2e.ts` first in pageExtensions) loads only the `.e2e.ts` one, so it re-exports the production `onRequestError`. Next reports `routePath` as the file path (`/t/[slug]/page`, `/auth/callback/route`), not the address.
