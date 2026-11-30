# Learning

- `vercel link` overwrites `.env.local`; back it up or re-pull env after linking.
- Deleting a Storage object needs a SELECT policy on that object as well as DELETE, or the delete silently removes nothing.
- Safari cannot encode WebP with `canvas.toBlob`; encode with a WASM encoder (`@jsquash/webp`) instead.
- Playwright's WebKit cannot simulate a touch drag; test drag-to-reorder on desktop Chromium and the touch path by other means.
- In Next 16 `middleware` is renamed: the file is `src/proxy.ts`.
- GitHub Pages cannot send a 301; use `meta refresh` + `location.replace` + `rel=canonical` + a visible link, and a `404.html` to cover every sub-path.
- Fixture routes must be compiled out of production (`*.e2e.tsx` pages only when `E2E_FIXTURES=1`); `check:prod-build` greps the build for leaked markers.
- Photos hung on the 3D tree sit at random spots, so tests must scan for a tappable photo rather than click fixed coordinates.
- Test runs that hit Supabase Storage public URLs burn egress; intercept them with Playwright routes and serve local images.
