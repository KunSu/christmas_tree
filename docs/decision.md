# Dashboard decisions

Metric codes (A1, N4, D·3, P0, …) are allowed only in this file. UI, code, anchors and comments use plain words instead; see `src/dashboard/catalog.ts`.

## Locked before PR 1 (Kun, metrics doc v2, 2026-12-08)

### D1 — Wish list detail is visible, owner-only, no export
Names and emails show only on a page only Kun can reach, with no export of any kind.
Why: he needs it to notify people when a country opens; access control manages the risk.
Alternative rejected: counts only, detail via Supabase Studio.

### D2 — Events live in `christmas_tree.events`
Written through a rate-limited `log_event` RPC (PR 2).
Why: the funnel must join events with trees/photos/auth.users in one database; Vercel Web Analytics custom events need Pro and cannot be joined.

### D3 — CTR definitions
CTR is measured by UV. Landing CTRs (B3, C4) count signed-out visitors only. Demo CTR (C3) counts everyone.

### D4 — Funnel scope
The new-Owner funnel covers new Owners only, a 7-day window, cohorts grouped by arrival day.

### D5 — North star
North star = N1, delivered trees.

### Other locked decisions
- `join_wishlist` limits stay as coded: 20 new rows/min site-wide → wishlist_busy; 10 000 rows → wishlist_full.
- Daily trends span the 365 days ending today.
- Layout = prototype D (sidebar grouped by question, one group per screen). Prototypes stay local, never committed.

## Grilling 2026-12-08 (PR 1)

### Access control
Server-side env allowlist `DASHBOARD_OWNER_IDS` (Supabase user ids), checked against the verified session's `sub`. Empty or unset means nobody; everyone else, and every Dedicated domain, get a plain 404.
Why: one user, native Supabase Google auth already exists; no new auth mechanism invented.

### Routes and headers
`/dashboard` on the main domain; groups at `/dashboard/<slug>`; `noindex`, `X-Robots-Tag`, `Cache-Control: private, no-store`.

### Internal and test exclusion
Internal accounts = the same allowlist. Test accounts are recognised by email shape `e2e-…@example.com`. Imported trees (demo, minnie, rose) are excluded by slug, inside the query only.

### Overview layout
Overview carries prototype C's "需要你看一眼" table (关注项 / 读数 / 发生了什么) into prototype D.

### Plain-language rule
No metric or priority codes anywhere in UI, code, anchors or comments. P0 shows as "重点". Data state: "已有数据" / "待接入". UV, PV, CTR, cohort, p50, Owner, Visitor stay English. Storage → 文件存储, egress → 下行流量.

### 指标定义 screen scope
Holds definitions, caveats, data sources and the general rules only. The never-list and these decisions live only in this file.

### Time windows
Today / 7 days / since launch (2026-12-06), in LA calendar days, change flow numbers only. Snapshot metrics say "当前".

### Real vs. pending metrics in PR 1
Real from existing tables: A1, A2, A3, N3, N4, N13, and funnel steps 3–5 as a lower bound (photos and trees are hard-deleted). Everything else shows "待接入".
Superseded in PR 4: the whole funnel, steps 1–6, comes from Events (see "The funnel from Events" below); the table-based lower bound is gone.

### Attention rules
Capacity ≥80% yellow, ≥100% red. Any US person on the Wish list → yellow. Unreadable sizes → yellow. Empty-tree rate is never coloured.

### N4 storage and database size
Comes from a new service_role-only RPC `christmas_tree.dashboard_sizes()` (project-wide, all buckets, free-plan limits 1 GB / 500 MB). Egress is a link to the Supabase usage page. The migration is applied to the live project only after Kun says so.

### Theme
Dark default ("Charcoal Ink"), light ("Alabaster") toggle, remembered in the browser.

### E2E strategy
Uses real access control (one persistent test account with a fixed id, about one extra MAU and no other quota) and fixture data through the test-only fetch hook, so no real Wish list data reaches a test browser.

### Spec location
Kept locally at `docs/specs/dashboard-shell.md`, not as a GitHub issue.

### Refusals and the internal address (accepted residual)
Decision: `/dashboard` (any case, any group) answers a refused request exactly like an unknown address, plain and RSC. The pages themselves live at the internal address `/site-dashboard`, reached only through a rewrite that needs a header the proxy sets for the allowlisted owner. A direct request to the internal address is always a 404 with no data, but two probes can still tell it from an unknown address: an `RSC: 1` request gets `x-nextjs-rewritten-path`, and a percent-encoded spelling (`/site%2Ddashboard`) gets the gate's own 404 with a different `Cache-Control`.
Why accepted: no data or secret leaks, and the repo is public, so the route's existence is already readable on GitHub. Equalising every 404 on the site would need a site-wide fallback rewrite, a larger blast radius than this leak. Revisit if the repo goes private.

## Events review round 1 (Kun, 2026-12-09, PR 2+3)

### Two guards on Events volume
- `/api/sync` drops a browser batch that has no valid Visitor ID cookie: it answers 204 and writes nothing.
- `log_event` caps the whole site at 200 000 Events per America/Los_Angeles day, counted with the per-minute site-wide limit. Past it a batch is turned away as `server_busy`, counted in `events_turned_away`, with `retry_after` the seconds to the next LA midnight, at most 3600. The day's counter is a row of its own in `events_rate`, kept through the 2-minute pruning and pruned after 2 days.
Why: a flood from anywhere must not fill the free-plan database (500 MB) before anyone looks. The Visitor ID is the browser's own cookie, so a script that sends a new random one each time is not held by the per-visitor limit; what bounds it is the site-wide 5 000 a minute and 200 000 a day. Past the day's cap the rest of that day's Events, real visitors' and the server's alike, are turned away and counted (accepted: worst case ~50 MB a day instead of ~1.8 GB).

### Slug timing beyond one batch (accepted residual)
A batch looks each slug up once (one `tree_view` and one `pin_result` per slug and result), and `accepted` counts known and unknown slugs the same way. Across batches, the time a lookup takes can still differ between a slug that exists and one that doesn't.
Why accepted: the site-wide limits bound how many guesses all callers together get, and the Tree page itself already answers whether a slug exists.

### Database-trigger Events outside all limits (accepted residual)
Events the database writes itself (Tree and photo triggers, through the writes the site already limits) skip the per-minute limits and the daily cap.
Why accepted: they come only from writes that have limits of their own (3 Trees per Owner, 20 photos per Tree, 1500 photos site-wide), and turning them away would lose the facts the funnel counts.

## Dashboard metrics (PR 4, 2026-12-10)

### The funnel from Events
All six steps come from Events. The group is the signed-out Visitor IDs whose first landing view in the window falls on that LA day; each later step counts within 7 days of arriving and after the step before: a sign-in click, an ok `auth_result` with `is_new_user` on the same Visitor ID, that account's first Tree, that Tree's first photo, that Tree's first delivery. "Through the Demo tree" is last touch, inferred (landing views carry no source): a landing view comes from the Demo tree when the same visitor clicked "Make your own tree" on the Demo tree (not on the not-found or deleted page) earlier on the same LA day and it is the first landing view after that click; someone who clicks sign in takes the source of their last landing view at or before that click, everyone else that of their arriving landing view; the rest are "straight". That button leads back to the landing page, so the usual way is landing → Demo tree → "Make your own tree" → landing → sign in, and "before arriving" left the Demo path near zero (Kun, 2026-12-10); a click with no lower bound let a Demo tree visit weeks earlier claim a later visit, so it is bounded to the same day (Kun, 2026-12-11). Residual: with several tabs the first landing view after the click may not be the one signed in from, and a Demo tree click that day that did not lead to that view still counts. A Tree first opened while it was still empty is not delivered in the funnel; a delivery in the same hour as the photo counts (tree views are cut to the hour). This replaces PR 1's table-based lower bound for steps 3–5.
Why: only Events tie the later steps to the people who arrived; the tables cannot, and photos and Trees are hard-deleted.

### Debug mode's recording start
Debug mode's sample starts recording 300 days before the day it is made for, the same day on every screen.
Why: the spec asks Debug mode to show the gap before recording started; with the start on the first day of the 365-day trend, no Event trend would ever draw 未记录. The cost: before late December the sample's Event trends show no Christmas peak (last year's is before the start); the Wish list and the table-based numbers keep the whole year.

### Server errors on other routes
A server error on a route other than the four recorded templates (`/`, `/auth/callback`, `/start`, `/t/[slug]`) is recorded as `server_error` with `route: 'other'` and its error type, never with its path, message or anything of the request (Kun, 2026-12-11; migration `20261210070000`). The health group's "other" row counts `route = 'other'`; a server error stored without a route (only a malformed write) counts in "all" and the trend, in no row.
Why: before, they were dropped, so a failure on any other page (Your trees, the Dashboard, `/api/sync`) never showed up; the spec asks that any unforeseen failure lands somewhere.

### The Demo tree's Owner
The Demo tree's Owner, left out of every count, is any account that owns a Tree whose slug is not 10 characters long (`_dashboard_excluded_accounts`): `create_tree` makes every slug 10 characters, the import script names its Trees itself (Kun kept this rule, 2026-12-11).
Residual (accepted): an imported Tree with a 10-character slug, on an account that owns no Tree with a slug of another length, is counted like anyone's.

## Not on the Dashboard (metrics doc §never)

- Tree slugs / Share links (a slug opens the tree; tree-level detail shows only the first 8 chars of tree_id).
- Tree names ("For …"), photos, notes, signatures, PINs or their hash, IPs, raw user agents, Owners' emails.
- Cumulative totals without a denominator (e.g. all-time PV).
- The privacy page must change in the same PR that adds visitor_id and events (PR 2).
