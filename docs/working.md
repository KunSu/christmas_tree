# Working agreement

For agents building in this repo. [learning.md](learning.md) has the pitfalls.

- Acceptance means it works and matches the existing style. Pixel-identical output is never the bar unless a ticket says so in those words.
- A ticket that needs new test infrastructure (a harness, a comparison build, a new kind of fixture) starts with a spike of at most 30 minutes that reports what it would take; build it only after that is accepted.
- A UI prototype starts from the real look: `src/config/theme.ts`, `src/app/globals.css` and `src/components/Experience.tsx`. Prototypes in another style get redone.
- Verify with `npm run typecheck`, `npm run lint` and `npm run test:changed` while working, the full `npm run test:e2e` once before the commit.
