# Spec: Dashboard shell and the numbers the tables already give (PR 1 of 4)

Status: ready for implementation (2026-12-08). Decisions behind it: [`docs/decision.md`](../decision.md). Terms: `GLOSSARY.md` (Dashboard, Delivered tree, Internal account, Owner, Visitor, Wish list, Dedicated domain).

## Problem Statement

The site is live and gifts are being made, but the site owner cannot see any of it. Who is on the Wish list and from where lives only in a database table that the Data API keeps closed. Whether Trees stay empty, and how close the site is to its hard limits (1500 photos site-wide, the free Storage and database quotas, 10 000 Wish list rows), is invisible until a user is silently refused. Nothing records page views or clicks yet, so the questions the owner asked (landing, demo, conversion) cannot be answered at all today, and there is no single place that says which numbers exist and which are still waiting for data.

## Solution

An owner-only Dashboard at `/dashboard` on the main domain, laid out like the chosen prototype D: a collapsible sidebar grouped by question, one group per screen. Every number that the existing tables can give is real from day one: the Wish list in full, people per country, daily joins over the past 365 days, the empty-tree rate, capacity, ceilings, and a lower-bound estimate of steps 3 to 5 of the new-Owner funnel. Every number that needs recorded events shows an honest "待接入" state instead of a fake value. A "需要你看一眼" table on the overview lists what is red or yellow and what happened. A "指标定义" screen states every metric's definition, caveats and data source, and the general rules. For anyone other than the site owner, and on any Dedicated domain, the page does not exist.

## User Stories

1. As the site owner, I want `/dashboard` on the main domain to open only for my own account, so that the Wish list's names and emails stay private.
2. As a Visitor who is not signed in, I want `/dashboard` to answer like any address that does not exist, so that I learn nothing about it.
3. As a signed-in Owner who is not the site owner, I want `/dashboard` to answer with the same 404, so that nobody can tell an owner-only page is there.
4. As a Visitor on a Dedicated domain, I want `/dashboard` to be a 404 there too, so that a gift's own domain never exposes owner pages.
5. As the site owner, I want the allowed accounts to come from a server-side setting, so that I can change them without a code change and nothing about them is in the public repo.
6. As the site owner, I want an unset or unreadable allowlist to lock everyone out, so that a missing setting never opens the page.
7. As the site owner, I want the decision to rest on my verified session, so that no cookie or header the browser makes up can get in.
8. As the site owner, I want every read to happen on the server with the secret key, so that the key never reaches a browser.
9. As the site owner, I want search engines told not to index the Dashboard and no shared cache to keep it, so that it never shows up anywhere.
10. As the site owner, I want my own accounts treated as Internal accounts, so that my test Trees and sign-ups do not inflate the numbers.
11. As the site owner, I want the automated tests' throwaway accounts left out of every number, so that test runs against the shared database do not count.
12. As the site owner, I want the Demo tree and the imported family and Rose trees left out of every tree number, so that only Trees made through the product count.
13. As the site owner, I want a sidebar whose groups are questions (概览, 等候名单, 首页, 示例树, 新树主转化, 健康, 增长, 记录接入, 指标定义), so that I go straight to what I want to know.
14. As the site owner, I want each group to open its own screen with the question as its title, so that one screen answers one question.
15. As the site owner, I want metric-level links under each sidebar group, marked when a metric is 重点 and when it is red or yellow, so that I can jump to the one that needs me.
16. As the site owner, I want to collapse the sidebar, so that the charts get the width on a small laptop.
17. As the site owner, I want a ⌘K search over metric names, so that I can jump to any metric without knowing its group.
18. As the site owner, I want a dark and a light theme that I can switch and that is remembered, so that the Dashboard is comfortable at any hour.
19. As the site owner on my phone, I want the sidebar as a drawer, so that the Dashboard works at 390 px wide.
20. As the site owner, I want one global time window (今天, 近 7 天, 上线以来) that changes the flow numbers, so that I can compare today with the season so far.
21. As the site owner, I want snapshot numbers labelled "当前" and unaffected by the window, so that I never misread a current state as a window total.
22. As the site owner, I want the overview to lead with the Delivered tree north star, so that I see first whether gifts are being received.
23. As the site owner, while events are not recorded yet, I want the north star card to say plainly that it is waiting for data, so that I am not shown a made-up number.
24. As the site owner, I want a "需要你看一眼" table on the overview with each red or yellow item, its reading and one sentence on what happened, so that I know at a glance why something is flagged.
25. As the site owner, I want overview rows that lead into each group with its headline number or "待接入", so that the overview is also the map.
26. As the site owner, I want every metric labelled "已有数据" or "待接入", so that I always know whether a number is real yet.
27. As the site owner, I want 重点 metrics to look more prominent than the rest, so that the important ones stand out without reading labels.
28. As the site owner, I want hovering or tapping a metric to show its one-line definition and a link to its full definition on the 指标定义 screen, so that I can check what a number means on the spot.
29. As anyone reading the Dashboard, I want no metric codes or priority codes on screen, so that every label reads in plain words; UV, PV, CTR, cohort, p50, Owner and Visitor may stay as they are.
30. As the site owner, I want the full Wish list (first name, last name, email, country with its English name, joined at), newest first, so that I can email people when the site opens where they live.
31. As the site owner, I want no export of any kind on the Wish list, so that the list never leaves the page.
32. As the site owner, I want people per country with share, new in the last 7 days and a total row, sorted by count, so that I can decide where to open next.
33. As the site owner, I want rows from before the country column shown as "Unknown", so that the total still adds up.
34. As the site owner, I want the US row highlighted and flagged, so that I notice when US visitors think the site is closed to them.
35. As the site owner, I want to know that rows are unique emails, so that I do not mistake them for submissions.
36. As the site owner, I want daily Wish list joins as a bar chart over the past 365 days ending today, zoomable to 14, 30 and 90 days, with the launch day marked and the days before launch visibly hatched, so that the empty months read as "not launched" rather than "no interest".
37. As the site owner, I want each bar to show its date and count on hover, so that I can read exact values.
38. As the site owner, I want the empty-tree rate (Trees created at least 24 hours ago, not deleted, still with no photo, over all such Trees), so that I see whether the upload step stops people.
39. As the site owner, I want capacity shown as used over limit for site photos (1500), Wish list rows (10 000), file storage and database size (against the free plan, for the whole project), so that I see a limit coming before users hit it.
40. As the site owner, I want capacity items yellow at 80% and red at 100%, so that the warning comes early.
41. As the site owner, I want a link to the Supabase usage page for download traffic (egress), so that I can check the one quota no table can tell me.
42. As the site owner, until the database part of this change is applied, I want file storage and database size to say they cannot be read yet, flagged yellow, so that a missing step is visible.
43. As the site owner, I want ceilings (Trees with 20 photos, Owners with 3 Trees, median photos per Tree), so that I can judge whether the limits are too tight.
44. As the site owner, I want steps 3 to 5 of the new-Owner funnel (signed up, made a first Tree within 7 days, added a first photo within 7 days) estimated from the tables, grouped by sign-up day, so that I see conversion before events exist.
45. As the site owner, I want that estimate labelled as a lower bound with the reason (photos and Trees are hard-deleted), so that I do not over-read it.
46. As the site owner, I want sign-up days whose 7-day window has not closed for everyone (today earlier than the sign-up day + 8) marked "进行中", so that unfinished cohorts are not read as final.
47. As the site owner, I want the median time from sign-up to first Tree and from first Tree to first photo, so that I see where people slow down.
48. As the site owner, I want funnel steps 1, 2 and 6, all of 首页 and 示例树, and the event-based health and growth metrics shown with "待接入" and the events they wait for, so that the Dashboard is complete in shape and honest in content.
49. As the site owner, I want a 记录接入 screen listing every planned event in plain words and its status, so that I can follow the instrumentation work.
50. As the site owner, I want a 指标定义 screen with each metric's definition, caveats and data source, and the general rules (time zone, windows, UV, PV, CTR, environment, internal traffic, bots, host, device), so that the definitions live with the numbers.
51. As the site owner, I want the Dashboard never to show a Tree's Share link, slug, name, Notes, photos, PIN, an IP, a raw user agent or an Owner's email, so that seeing the Dashboard never opens anyone's Tree.
52. As the site owner, I want a clear message if the server lacks its secret key, so that a misconfigured deploy is obvious and not a blank page.
53. As the site owner, I want the UI copy in Chinese, so that I read it at a glance.

## Implementation Decisions

- **Access gate.** One server-side gate guards every Dashboard layout and page and runs before any read. It refuses (with the framework's not-found response, identical to an unknown address) when the host is a Dedicated domain, when the allowlist is empty or unreadable, when there is no verified session, or when the session's user id is not on the list. The allowlist is a server-only environment variable of comma-separated Supabase user ids; entries that are not UUIDs are dropped. The user id is the verified session's subject (signature-checked claims), never anything the client states. The gate returns a proof value that only it can create, and every data loader requires that value, so no read can happen without passing the gate. The gate is cached per request. The decision itself is a pure function (user id, allowlist, on-a-tree-host) so it can be tested alone.
- **Internal accounts.** The same allowlist marks Internal accounts. Test accounts are recognised by the automated tests' email shape. The imported Trees (demo, minnie, rose) are excluded by slug inside the server-side query only; slugs are never selected or sent.
- **Data loading.** A server-only loader makes a secret-key client per request and reads the Wish list rows, the auth users (id, email, created at), the Trees (id, owner, created at, deleted at), the photos (tree id, created at) and the sizes. Reads page through all rows (the Data API returns at most 1000 per request). Missing secret key is a distinct state rendered as a message to the site owner. Missing sizes function is a distinct state ("迁移未应用"), not an error.
- **Metrics module.** All numbers come from one pure function: snapshot + window + now → the Dashboard's view model (every metric's value or "待接入", the attention list, sidebar counts). Days are America/Los_Angeles calendar days; launch day is 2026-12-06; trends span the 365 days ending today. Windows: today, the last 7 days including today, since launch. Window applies to flow numbers (Wish list joins in the window, funnel cohorts in the window); snapshot metrics (Wish list detail, empty-tree rate, capacity, ceilings) ignore it and are labelled "当前".
- **Funnel estimate from tables.** Cohort = sign-up day of a non-test, non-internal user. Made a first Tree = the user's earliest existing Tree was created within 7 days of sign-up. Added a first photo = that Tree got its earliest photo within 7 days of sign-up. A cohort is "进行中" until its last member's 7 days are over: while today is earlier than the sign-up day + 8. Medians in hours between the steps. Labelled as a lower bound.
- **Attention rules.** Only the metrics doc's rules plus one: each capacity item yellow at ≥80%, red at ≥100%; US people on the Wish list → yellow; sizes unreadable → yellow. The empty-tree rate has no threshold and is never coloured.
- **Capacity limits.** Site photos 1500, Wish list rows 10 000, database 500 MB, file storage 1 GB (Supabase free plan, whole project, all buckets). Download traffic is a link to the project's Supabase usage page, derived on the server from the project URL.
- **Schema change.** One migration adds a security-definer function in the `christmas_tree` schema returning the database size and the total size of all Storage objects, executable by `service_role` only (revoked from public, anon, authenticated). Written under the existing migrations, consistent with them; applied to the live project only after the owner says so.
- **Metric catalog.** One catalog defines every metric: a descriptive key (no metric codes in code, anchors or comments), plain Chinese name, group, whether it is 重点, data state (已有数据 / 待接入), one-line definition, caveats, data source, and the events it waits for. Sidebar, search, hover cards, empty states and the 指标定义 screen all render from it. Metric codes appear only in `docs/decision.md`.
- **Routes.** `/dashboard` is the overview; each group is `/dashboard/<english-slug>` (wishlist, landing, demo, funnel, health, growth, events, definitions); metric anchors are descriptive slugs. An unknown group is a 404 (after the gate). The time window is a URL search parameter so a view can be bookmarked.
- **Layout and UI.** Rebuilt from prototype D, not copied: its dark ("Charcoal Ink") and light ("Alabaster") tokens as CSS variables scoped to the Dashboard; dark by default, choice remembered in the browser. Interactive parts (sidebar collapse, mobile drawer, ⌘K search, theme, chart range, hover cards) are client components; all data arrives already computed from the server. The Dashboard scrolls inside its own frame, the site's one-screen body rule is untouched. UI copy in Chinese; Wish list detail rendered with normal escaping only.
- **Charts.** Single-series bars in one accent colour; red and yellow are status colours, always paired with an icon and a word. The 365-day chart: range switch 14 / 30 / 90 days / full year, launch marker, hatched pre-launch range, per-bar hover with date and count, and a plain data table alternative.
- **Response headers.** Dashboard responses carry `noindex` (metadata and `X-Robots-Tag`) and `Cache-Control: private, no-store`.

## Testing Decisions

- A good test drives a seam from outside and checks what the site owner or a stranger would see, never internal helpers or markup structure.
- **Seam 1, the metrics function.** Unit specs (Playwright `unit` project, no browser) feed in-memory snapshots and check the view model: LA day boundaries around midnight, the Unknown country, the US flag, shares and totals, the 365-day series and launch day, 24-hour and deleted rules of the empty-tree rate, test / internal / imported exclusions, capacity thresholds at 79.9 / 80 / 100%, unreadable sizes, funnel 7-day edges, "进行中" cohorts, first-Tree choice, medians, and that windows change flow numbers but not snapshots. The allowlist parser and the gate decision are tested here too. Prior art: the purge spec with an in-memory store.
- **Seam 2, HTTP and the browser.** Against the local production build: anonymous, signed-in non-allowlisted and Dedicated-domain requests all get a 404 whose body matches an unknown address and contains no Dashboard words; the allowlisted test account gets the page with noindex and no-store headers, sees the sidebar groups, opens ⌘K, switches theme, opens the Wish list screen and finds no export control, and the phone viewport shows the drawer. The allowlisted account is one long-lived test account with a fixed id (about one extra monthly active user, nothing else from the free quotas); the test server's allowlist names it. Dashboard data in these runs comes from fixtures through the existing test-only fetch hook, so no real Wish list data reaches a test browser and assertions are exact. Prior art: the routing spec (Host header for domains), the owner specs (signed-in sessions), the get_tree fixture hook.
- **Seam 3, database privileges.** A SQL test checks that anon and authenticated cannot run the sizes function and service_role can. Prior art: the delete-now SQL test. Until the migration is applied it runs once with the migration wrapped in a rolled-back transaction.
- The production-build check keeps passing (no fixture markers in a normal build).

## Out of Scope

- The events table, the `log_event` RPC, triggers, retention and the privacy page change (PR 2).
- Client and server instrumentation (PR 3) and wiring the event-based screens (PR 4): landing, demo, funnel steps 1, 2 and 6, and the event-based health and growth metrics stay "待接入".
- Any export, any write action, any change to `join_wishlist` limits.
- Applying the migration, pushing, opening the pull request and deploying, each of which waits for the owner.
- Committing the prototypes anywhere; the v2 metrics document stays a local archive.

## Further Notes

- The handoff, prototypes and v2 metrics document are archived outside the repo in the MinionAI session folder of 2026-12-08.
- The Dashboard needs `DASHBOARD_OWNER_IDS` and `SUPABASE_SECRET_KEY` in the Vercel server environment (Production; Preview if wanted) before it shows anything; until then it is a 404 for everyone, which is the safe failure.
