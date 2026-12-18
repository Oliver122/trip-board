# Test report — Step 60 (2026-12-18)
**Verdict:** PASS (the flaky `MentionField.test.tsx` found by the first run is fixed, see Failures; T-60-16 is manual and open)

| Check | Result |
| --- | --- |
| lint (eslint + prettier) | pass |
| typecheck | pass |
| unit+api (api) | 446/448 in the full run; the 2 failures (T-08-07 images, T-47-02 photos) pass when run alone, so they are load flakes. Both passed 24/24 on rerun |
| unit (web) | 456/459 in the full run; `MentionField.test.tsx` fails intermittently (see Failures). `News.test.tsx` and `KindsSection.test.tsx` failed once under load and pass alone |
| scripts (`pnpm test:req`) | 255/255 pass |
| e2e chromium+firefox (smoke, discord-notifications, trip-updates, a11y) | 33 passed, 1 failed: T-31-11 (step 31, delete confirmations); it passes alone on rerun (flake) |
| e2e webkit (Docker runner, `scripts/run-e2e-tests.sh`; the host lacks WebKit's system libraries) | 17 passed (head agent) |
| checks.sql | not run (no DB script run in this report; T-60-19 is covered by `db/schema.test.ts`, which passed) |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-60-01 | e2e | pass | e2e/discord-notifications.spec.ts, e2e/smoke.spec.ts |
| T-60-02 | unit | pass | web/src/no-home.test.ts |
| T-60-03 | api | pass | auth/notifications.test.ts |
| T-60-04 | e2e | pass | discord-notifications.spec.ts |
| T-60-05 | unit | pass | comments/mentions.test.ts |
| T-60-06 | api | pass | comments/notify-routes.test.ts, notify/discord.test.ts |
| T-60-07 | api | pass | same |
| T-60-08 | api | pass | updates/updates.test.ts |
| T-60-09 | api | pass | notify/discord.test.ts, ops/counters.test.ts |
| T-60-10 | api | pass | config.test.ts, auth/notifications.test.ts |
| T-60-11 | e2e/unit | pass | trip-updates.spec.ts, MentionField.test.tsx (16/16 after the fix), body.test.tsx |
| T-60-12 | a11y | pass | trip-updates.spec.ts, discord-notifications.spec.ts (both themes, Chromium, Firefox, WebKit), MentionField.test.tsx |
| T-60-13 | unit | pass | comments/Updates.test.tsx |
| T-60-14 | unit | pass | deploy-env.test.ts, ServiceHealth.test.tsx, admin/ops.test.ts |
| T-60-15 | unit | pass | scripts/discord-bot-guide.test.mjs |
| T-60-16 | manual | manual/open | Open until the user has set up the bot with docs/DISCORD_BOT.md |
| T-60-17 | api | pass | notify/discord.test.ts |
| T-60-18 | api | pass | notify/discord.test.ts |
| T-60-19 | db | pass | db/schema.test.ts, docs/database/checks.sql |

## Failures
- Fixed: `apps/web/src/comments/MentionField.test.tsx` (T-60-11, T-60-12) failed in 4 of 6 runs here (`aria-activedescendant`, Enter and Tab inserts). Cause: the list's keydown listener was added in a passive `useEffect`, so a key pressed right after the list appeared could go unhandled, in the test and in the app. It is now added in `useLayoutEffect`; afterwards 16 of 16 runs passed with four runs in parallel, and `e2e/trip-updates.spec.ts` and `e2e/discord-notifications.spec.ts` passed again on Chromium and Firefox (18 passed).
- Load flakes that pass alone: T-08-07, T-47-02, T-55-09 (News.test), KindsSection, and e2e T-31-11. These ran while the head agent's replay ran the full suite in parallel and both used the same MinIO bucket; none is step 60 code, and all passed in the head agent's earlier full runs (api 448/448, web 459/459, e2e 34/34 on Chromium and Firefox).

## Global DoD (G-1..G-10, walked by the head agent)
| ID | Result |
| --- | --- |
| G-1 | Every automated T-60 test passes; T-60-16 is manual |
| G-2 | `pnpm lint`, `pnpm typecheck`, `pnpm test` pass |
| G-3 | `GET`/`POST /trips/:id/updates` have 200/201, 400, 401, 403, 404 tests (T-60-08); `PATCH /me` 400/401 (T-60-03) |
| G-4 | All new UI text in `en` and `de` (`account.notifications`, `news.updates`, `mentions`, `admin.dashboard.health.dm`, two activity labels); `home` removed |
| G-5 | axe: account page (switches on and disabled), News panel with updates, open mention list, both themes, three browsers |
| G-6 | Not attached as screenshots; the e2e and a11y specs ran at desktop size and T-42-19 at 390 px |
| G-7 | Updates section has loading, empty and error states (T-60-13); the DM chart has an empty state |
| G-8 | `docs/DISCORD_BOT.md` new; README, PROJECT_SCOPE §9, DATABASE.md, SYSTEM_OVERVIEW, `.env.example`, `deploy.env.example` updated |
| G-9 | Migration `0011_discord_notifications.sql`; `docs/database/schema.sql` matches; `checks.sql` has 105 checks and passes (T-01-01, T-60-19) |
| G-10 | `user.notifications_update` (T-60-03) and `update.create` (T-60-08) are recorded in the write's transaction |
