# ShopEz memory

Updated: 2026-12-03
Repository: https://github.com/akeelebrahim/ShopEz
Source reviewed: e55a82b31a0055b39a2f746d2e74d01df4d2ae28 on main.
Security cleanup: a60dc37399d712e5cdb4b7639a3a9410360938f2.
Status: source reviewed; prototype, not production-ready. Live Supabase and hosting configuration remain unverified.
Read through Next action at startup. Later sections are task references, loaded on demand.

## Confirmed requirements
- Shopping lists, live product images/prices, complex dynamic websites, planner/shopper collaboration, and sharing between family or other approved users.
- BOTH user email confirmation and separate admin approval are required.
- Website sources must support add/edit/delete in the app. Refresh must support manual execution and app-configured automatic schedules.
- Existing Supabase backend must be inspected and reused; never assume the database is empty.
- Continuous feature development through Claude Code Pro, with short instructions and low repeated context cost.
- English + Arabic with RTL and light/dark responsive UI. Owner's "yes for all" is recorded as Paper UI Kit adoption; the kit is not yet present.
- Free tools and Vercel hosting preferred. Monetization intended, model undecided; preserve options.
- Owner grants development, commit, push, preview, and production deployment authority. No spending authorization.
- No live app URL or intended Vercel account/team has been confirmed.

## Verified implementation
| Area | Source observation |
| --- | --- |
| Frontend | Vite 6, React 18, TypeScript, React Router 6, Tailwind 4, Radix/shadcn-style components. |
| Commands | npm ci; npm run dev on port 3000; npm run typecheck; npm run build into dist. |
| Auth | src/contexts/auth-context.tsx auto-loads a mock user, accepts login/register without checking passwords, and stores the profile in localStorage. |
| Routes | src/App.tsx uses a generic authenticated guard, including admin routes. No actual admin authorization guard there. |
| Supabase | Client module and SQL exist. A configured database is owner-reported; deployed schema/policies/data were not inspected. |
| Lists/catalogue/admin | Reviewed pages use mock data. Create-list navigates without a database insert; add-to-list shows temporary UI state. |
| Playwright | Adapter returns fixed simulated products. Real browser code is commented out. |
| Firecrawl | Optional keyed HTTP request exists, but missing keys and empty extraction paths produce simulated products. |
| Pipeline | upsertProducts increments random simulated counters, without real database persistence. |
| Sources/schedule | Test source CRUD is React state; frequency fields exist. No deployed durable scheduler or worker is present in the tree. |
| SQL | Initial migration contains 15 tables, RLS policies, triggers, and functions. Live enforcement is unverified. |
| PWA | Manifest and service worker exist; shell caching is not proof of offline writes, sync, or safe account isolation. |
| Tooling | No test/lint/format scripts, test suite, CI workflow, vercel.json, workers directory, Paper UI Kit, or Claude config at reviewed commit. |

## Next action
Revoke the exposed Supabase secret key and replace frontend configuration with a publishable/anon key. Rotation is still unverified and requires authenticated Supabase project management access.
Then implement real email-confirmed/admin-approved authentication and authorization with a focused database migration and negative-access tests before deployment.
Finish each task before selecting another. Do not use README/PROJECT_STATUS completion labels as acceptance evidence.

## Source map
| Task | Read first |
| --- | --- |
| Routing/auth | src/App.tsx; src/contexts/auth-context.tsx; src/pages/auth.tsx; src/lib/supabase/client.ts |
| Lists/sharing/shopper | src/pages/shopping-lists.tsx; src/pages/shared-history.tsx; src/pages/shopper-mode.tsx; src/types/index.ts |
| Catalogue/prices | src/pages/catalogue.tsx; src/lib/utils.ts; src/lib/scraper/base-adapter.ts |
| Scraper | src/lib/scraper/types.ts; registry.ts; pipeline.ts; adapters/playwright-adapter.ts; adapters/firecrawl-adapter.ts |
| Source controls | src/pages/admin.tsx; src/pages/scraper-test.tsx |
| Data/auth policies | supabase/migrations/001_initial_schema.sql; docs/database.md; compare reset scripts cautiously |
| PWA | public/sw.js; public/manifest.json; src/hooks/use-service-worker.ts |
| Build/deploy | package.json; package-lock.json; vite.config.js; tsconfig.json; docs/deployment.md |
The architecture blueprint is about 123 KB. Search relevant sections rather than loading the whole document.
Some README documentation links point to files absent from the reviewed tree. docs/deployment.md describes a nonexistent workers/scraper directory and scripts. Verify commands against source.

## Security and release blockers
These are static source findings, not proof of a live exploit or an audit of the configured Supabase project.
1. Credential exposure: the public repository tracked a Supabase secret key under VITE_SUPABASE_ANON_KEY. The current branch no longer tracks .env and ignores .env variants. Historical copies remain; revoke/replace the key. Do not publish, log, test with, or copy the exposed value.
2. Mock authentication: production auth, email confirmation, admin approval, session recovery, and trusted first-admin provisioning are missing from the reviewed flow.
3. Profile privileges: profiles_update_own checks only the row ID; role and is_active lack column-level protection in the migration. Inspect live grants and restrict protected fields before using profiles.role for admin authorization.
4. Approval gates: profiles default to is_active=true and the migration lacks a separate admin-approval state. Policies generally trust authenticated users without owner-required approval.
5. Membership: shopping_lists_select_members does not filter membership status. Pending/rejected membership must not reveal a private list. Inspect mutually referencing list/member policies for recursion and verify with real policy tests.
6. Role boundaries: membership/item update policies do not restrict changes to the limited fields suggested by comments. Test unauthorized role changes, foreign-key changes, shopper-only status updates, and revocation.
7. Functions: calculate_list_totals is SECURITY DEFINER without an explicit list-membership check. Review executable grants, caller authorization, and search_path for all privileged functions.
8. Scraper isolation: browser-side test code accepts a Firecrawl key. Real browser execution and privileged database writes must move behind authenticated server boundaries, with SSRF/egress protection.
9. PWA isolation: service-worker fallback caches generic GET responses. Exclude auth/private API data, scope any offline list store by account, and clear protected data on logout/revocation.
10. Launch evidence: no live signup, policy, worker, scheduler, offline-sync, or deployment verification has been performed.
Test at least an anonymous user, unconfirmed user, pending user, approved owner, accepted member, unrelated user, revoked member, and admin. Use controlled fixtures and an isolated database, never destructive tests against existing data.
Supabase secret/service-role keys bypass RLS; publishable keys do not replace RLS. SQL presence and a browser route guard do not establish authorization.

## Scraping and scheduling
- Preserve app-managed sources and manual/scheduled modes as required behavior; existing frequency fields do not execute jobs.
- Implement a real server-side Playwright worker only after measuring packaging, startup, memory, timeout, and cost constraints.
- Prefer structured product data and deterministic extraction where adequate. Dynamic browsing must demonstrate a real target-site result, not simulation output.
- No simulated fallback in production. A failed parse preserves the last valid snapshot and returns stale/failed status.
- Reproduced money bug: BaseAdapter.cleanPrice removes decimal separators. Running the reviewed method body produced 650 for "BHD 0.650", 1850 for "1.850", and 12345 for "12.345". Fix with BHD/Arabic format tests before persistence.
- Validate finite positive prices and currency precision. Avoid double rounding and unstable identity based on price/name alone.
- Canonical/source identity must retain variant, store, region, currency, meaningful URL parameters, and unit/pack size.
- Persist jobs, due times, timezone handling, attempts, cancellation, and results. Authenticate scheduler/worker calls, deduplicate overlaps, and revalidate source/access changes.
- Bound response size, pages, retries, per-user/per-source quotas, request lifetime, and browser concurrency. Block unsafe URL schemes/ports, DNS targets, redirects, and subresources.
- Source deletion/disabling cancels future work. Do not cascade away historical shopping data without a product decision.
- Respect source access restrictions and content rights. Keep provenance and required notices. Paid APIs/proxies are optional spending decisions, not prerequisites.

## Claude Code Setup and the five sources
Status: sources reviewed and applied to these recommendations; plugins/skills/hooks are NOT installed by this document.
1. Essential assessor: https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-code-setup
   Use the official read-only assessment after repository orientation. It recommends tools; implementation and verification are separate steps.
   In the ShopEz checkout, inspect existing config and Claude version, then install from claude-plugins-official using /plugin with project scope, or the supported CLI:
       claude plugin install claude-code-setup@claude-plugins-official --scope project
   Ask: "Assess ShopEz using Claude Code Setup. Read CLAUDE.md and relevant memory.md sections. Recommend only 1-2 useful automations per category for Vite/React, Supabase approval/RLS, real Playwright scraping, and durable schedules. Prefer free tools, bounded context, and deterministic checks. Separate recommendations from installed configuration and executed checks."
2. Ponytail: https://github.com/DietrichGebert/ponytail
   Adopt reuse-first changes, small complete solutions, and focused reviews without cutting security, accessibility, error handling, or meaningful tests.
   Native installation is optional if it adds value beyond these rules. Inspect its hooks first; avoid overlapping always-on instruction packs and broad cleanup modes.
3. Agent Reach: https://github.com/Panniantong/Agent-Reach
   Optional developer research for public pages/repositories when existing tools are inadequate. It is not ShopEz's production scraper or scheduler.
   Keep login/session-copy channels off by default. No personal cookies in Git. External APIs, proxies, and transcription have separate cost/credential requirements.
4. Magnus skills: https://github.com/magnus919/agent-skills
   Load systematic-debugging, code-review, and secure-software-engineering when needed; use security-audit-methodology for a whole-app assessment. Install a small project-scoped selection, not the catalog.
5. Find Skills: https://www.skills.sh/vercel-labs/skills/find-skills
   Source: https://github.com/vercel-labs/skills/tree/main/skills/find-skills
   Added 2026-12-03. Official source, command reference, and MIT license reviewed. Documentation only; not installed or executed here.
   Purpose: find a missing task-specific skill. It is a developer discovery tool, not ShopEz product scraping or a production dependency.
   Check Node compatibility and the installed CLI help first. Current upstream README requires Node 22.20+.
   Project-scoped Claude Code install, from the ShopEz root:
       npx skills add https://github.com/vercel-labs/skills --skill find-skills --agent claude-code --yes
   On Windows PowerShell, use npx.cmd if execution policy blocks npx.ps1. Do not weaken execution policy.
   No --global or --all. Inspect source instructions, scripts, applicable license, and install diff first. Verify exact installed paths, source revision, lock entry, and Claude discovery. If Windows symlinks fail, use the documented --copy option.
   At a real capability gap, search a narrow query such as:
       npx skills find supabase rls testing
   Popularity is a search signal, not proof of security or suitability. Review compatibility and overlapping instructions. Prefer an existing local tool when sufficient.
   Preserve generated project skill lock/config files appropriate for reproducibility. Never copy user credentials or local session settings into Git.
Selected candidate setup for THIS source:
| Category | Recommendation and reason |
| --- | --- |
| Hooks/checks | Deterministic secret protection and task-end typecheck/build using the existing scripts. No nonexistent lint/formatter command or full build after every edit. |
| Skills | Root-cause debugging and secure-software-engineering for auth/RLS, money parsing, and server extraction. Load only for the matching task. |
| Integrations | Existing GitHub tools and Playwright CLI first. Add Supabase MCP only if needed, initially read-only against a verified development project. |
| Reviewer | A focused auth/RLS/scraper-boundary review when warranted, not a default parallel team. |
| Workflow | Source assessment, bounded change, negative-access or extraction tests, typecheck/build, preview verification, then authorized release. |
Record exact installed versions/source revisions and verify effective config before claiming setup complete. Do not silently enable a billed API mode.
Licenses: Vercel Skills is MIT (copyright Vercel, Inc. 2026); Ponytail and Agent Reach report MIT; selected Magnus files declare MIT; the Anthropic repository root reports Apache-2.0. Check applicable plugin/bundled notices and preserve required attribution before copying substantial material.
These files contain original project guidance and links, not vendored skill text or an app license change.

## Deployment
- Current frontend target: Vite preset, npm run build, dist output. BrowserRouter requires a verified SPA fallback for deep links on the selected host.
- Do not deploy mock login as production. Replace the leaked frontend credential with a publishable/anon key and enforce actual backend authorization.
- docs/deployment.md is a plan, not a runbook proven against this source. No Render worker currently exists. Do not run its worker commands or trust its backup claims without verification.
- Keep worker and UI deployment separate. Render is mentioned in old docs but not selected as a mandatory provider or assumed free.
- Vercel Hobby terms restrict commercial use. Monetization is intended, so validate hosting eligibility and budget before commercial release.
- Legacy Vercel Cron on Hobby is daily with coarse timing. Check current Schedules options/limits before promising configurable intervals.
- Supabase default SMTP is restricted testing infrastructure. General email confirmation needs a suitable custom SMTP setup and delivery test.
- Verify free-tier quotas, durable job capacity, backups/recovery, auth redirects, admin provisioning, environment separation, authenticated job dispatch, logs, health, and rollback.
- Vercel account/team/domain, actual Supabase schema/Auth settings, SMTP, storage, and worker destination remain unknown. Discover connected state before asking the owner for details already available there.
No paid plan, paid trial, payment provider, advertising service, affiliate setup, or production model API is authorized.

## UI and future monetization
Existing pages use English text, Tailwind classes, physical left/right styling, and emoji product placeholders. Arabic product fields are not a bilingual/RTL interface.
Paper UI Kit is absent. Obtain the intended kit and migrate in bounded UI tasks without changing data/auth behavior.
Keep subscription, household-plan, premium alerts/history, affiliate, and advertising options open. None is an approved implementation requirement yet.

## Verification and memory discipline
Handoff update, 2026-12-03: added Find Skills as the fifth setup source and CLAUDE_CODE_PROMPT.md as the complete one-time startup prompt. Rechecked the current saved instructions and package scripts. These documentation changes do not establish any local plugin installation, app fixes, database changes, or deployment.
Completed: repository metadata/tree and targeted source review; exposed-key type identified without disclosing its value; environment-file removal and ignore rules committed; isolated execution reproduced the price parser bug.
Not run: dependency installation, full typecheck/build, automated app tests, live database checks, browser UI checks, worker tests, or deployment.
This is documentation plus source hygiene. It does not establish app security, successful key rotation, or production readiness.
Update current state/next action after each task. Keep concise decisions, evidence, and blockers, not transcripts or duplicate code.
For setup/memory semantics: https://code.claude.com/docs/en/memory
For installation: https://code.claude.com/docs/en/plugins/install
For keys/RLS: https://supabase.com/docs/guides/api/api-keys and https://supabase.com/docs/guides/database/postgres/row-level-security
For email: https://supabase.com/docs/guides/auth/auth-smtp
For Vite client variables: https://vite.dev/guide/env-and-mode
For hosting: https://vercel.com/legal/terms and https://vercel.com/docs/cron-jobs/usage-and-pricing
