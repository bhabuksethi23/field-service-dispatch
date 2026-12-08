# Submission

Fill this in and commit it. This is the first file we open.

## Links

- **GitHub repository:** <public repo URL — https://github.com/bhabuksethi23/field-service-dispatch>
- **Live application:** <deployed URL — https://field-service-dispatch-chi.vercel.app>

## Notes for the reviewer

The backend (Render free tier) and database (Supabase free tier) both sleep after a period of
inactivity. The first request after a quiet spell can take up to a minute to respond while the
backend cold-starts — a second request right after will be fast. If the app looks stuck on first
load, that's what's happening; give it a moment and reload.

## Demo credentials

| Role | Email | Password |
|------|-------|----------|
| Dispatcher | dispatcher@fielddispatch.test | password123 |
| Technician | arjun@fielddispatch.test | password123 |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | React (Vite), react-router-dom, plain CSS | Fast dev loop, no build-config fighting; no CSS framework or chart library so every pixel on screen is something I wrote and can explain |
| Backend | Node.js, Express, raw SQL via `pg` (no ORM) | Started with Prisma, had to drop it when its engine-binary download was blocked by the sandbox's network allowlist — see `docs/decisions.md`. Raw SQL meant more hand-written queries but no hidden query generation |
| Database | PostgreSQL | Relational data with real foreign keys and the exact constraints the brief needs (status enums, one-way lifecycle, overlap checks) |
| Hosting | Supabase (Postgres) → Render (API) → Vercel (frontend) | All free tiers, in the order the brief itself suggests |

## Goal checklist

Mark each honestly. Partial is fine — say what is partial.

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Accounts and roles | Done | JWT + bcrypt login, two roles. No public signup — a dispatcher creates technician accounts (see `decisions.md`). Role is enforced in Express middleware on every protected route, not just hidden in the UI. |
| 2 | Jobs (CRUD + archive/restore) | Done | Full create/edit/view, archive and restore. Archived jobs are excluded from the active queue, the overlap-conflict check, and the dashboard counts. |
| 3 | Parts used | Done | Each line has a part name, quantity (must be > 0), and who recorded it. Shown on the job detail page and required (at least one) before a job can be marked COMPLETED. |
| 4 | Job lifecycle with rules | Done | UNASSIGNED → ASSIGNED → EN_ROUTE → ON_SITE → COMPLETED, enforced server-side via an explicit "allowed next status" map. A technician can only advance a job they're currently assigned to; a dispatcher can override at any step. Completing requires a note and at least one part. |
| 5 | Assignment with overlap conflicts | Done | Assigning a technician checks their other active assignments for a time-window overlap (half-open interval comparison, so back-to-back jobs don't false-positive) and rejects with a clear message if one conflicts. Uses `SELECT ... FOR UPDATE` so two dispatchers assigning the same technician at once can't both succeed. |
| 6 | Finding jobs (search/filter/sort/pagination) | Done | Server-side text search (customer name / address), filters by status, technician, date and archived state, sortable columns, pagination. A technician's results are always scoped to their own jobs server-side, regardless of query params sent. |
| 7 | Bulk-assign | Done | Select several unassigned jobs, assign one technician to all of them in one action. Each job is processed independently and the response reports per-job success or failure (so one conflicting job doesn't block the rest), plus a CSV export of a day's dispatch sheet. |
| 8 | Dashboard | Done | Headline counts (scheduled today, completed today, running late, unassigned), a status breakdown, a per-technician open-job breakdown, and a 14-day completed-jobs chart (hand-drawn inline SVG, zero-filled for days with none). |
| 9 | Audit timeline | Done | Every mutation (status change, assignment, unassignment, part added, note added) funnels through one `logEvent()` helper, so the timeline can't be bypassed by adding a new code path that forgets to log. Nothing updates or deletes a `job_events` row — it's genuinely append-only. |
| 10 | Running-late alerts | Done | Alerts list for the dispatcher with a per-job dismiss button. Dismissal is tied to the job's current time-window signature, not a plain boolean, so rescheduling a dismissed, still-late job makes the alert reappear instead of staying silenced forever. |

## How much time did you actually spend?

Roughly a full day's focused work end to end: schema and backend first (including the Prisma-to-raw-SQL
pivot partway through, which cost real time but was the right call given the environment), then the
frontend pages, then a pass of manual testing against the API with curl and visual checks of every page,
which is how both bugs mentioned in `docs/ai-prompts.md` actually got caught.

## What would you do next, with another 12 hours?

Real-time updates — right now the nav bar's alert count polls every 30 seconds rather than pushing
updates, which is fine for a demo but wouldn't hold up with several dispatchers working at once. I'd
also want proper automated tests (the testing here was thorough but manual — curl scripts and
Playwright screenshots, not a committed test suite), and I'd look at the one unaddressed race condition
noted honestly in `docs/schema.md` (two requests touching the same job's parts/events outside the
single-job lock a dispatcher assignment already takes).

## What are you least happy with in this codebase, and why?

The hand-written SQL in the job routes repeats the same join pattern (job → assignments → technicians,
job → parts, job → events) in a few different places rather than going through one shared query-builder.
It works and it's readable file-by-file, but a query-building ORM — which I'd originally planned to use
before the environment ruled Prisma out — would have kept that logic in one place instead of letting it
drift slightly between routes.
