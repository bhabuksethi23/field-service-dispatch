# AI prompts

The prompts you actually used, in the order you used them, grouped by what you were trying to achieve. For each significant one: what you asked, what you got back, and what you had to correct.

Include at least one prompt that produced something wrong, and what you did about it.

If you did not use AI at all, say so here, and describe your process instead.

## Scaffolding the backend and designing the schema

### Prompt
"Set up an Express + Postgres backend for a field service dispatch app with these entities: users (dispatcher/technician), jobs, technician assignments, parts used on a job, and an append-only audit log of job events. Use Prisma as the ORM and write the schema."

### What you got
A working Prisma schema and an Express skeleton with a Prisma client.

### What you corrected
Nothing about the schema design itself — the entity list and relationships were right. But when I tried to actually run the migration, `prisma migrate` failed: it couldn't download its query-engine binary because the sandbox's network allowlist blocks the host it fetches from (`binaries.prisma.sh`). This wasn't a prompting mistake, it was a real environment constraint, so I asked for a different approach.

## Pivoting off Prisma after the engine download kept failing

### Prompt
"Prisma's engine binary download is blocked here and I can't fix the network access. Rewrite the schema as plain SQL and the data-access layer using the `pg` package directly, with a small migration script that just runs the SQL file. Keep the same tables and columns."

### What you got
`server/db/schema.sql` with the five tables (users, jobs, job_assignments, parts_used, job_events) plus a sixth table for alert dismissals that came up later, a `scripts/migrate.js` that applies it, and a `src/db.js` with a connection pool and a `withTransaction` helper.

### What you corrected
This one worked on the first pass for the schema itself, but it meant every query I'd have gotten "for free" from an ORM (joins, nested writes) now had to be hand-written in SQL across every route file. I treated this as the project's one required "decision you'd make differently" (see `decisions.md`, Decision 1) rather than something to paper over — it's a genuine trade-off: more code to write, but no hidden query generation to debug, and one less moving part depending on network access I didn't have reliable control over.

## Auth and server-side role enforcement

### Prompt
"Add JWT login with bcrypt password hashing. Two roles, DISPATCHER and TECHNICIAN. Write an Express middleware that checks the role server-side on every protected route — I don't want the frontend just hiding buttons, the API itself has to refuse a technician's request to another technician's job."

### What you got
`middleware/auth.js` with `requireAuth` and `requireRole`, plus the login/me routes. The role check was applied correctly on the dispatcher-only routes (creating technicians, viewing the dashboard, bulk-assign).

### What you corrected
The first pass didn't scope the job-list query for technicians — a logged-in technician calling `GET /api/jobs` with no filters got every job in the system, not just their own. I added an explicit line in the query route that overwrites `technicianId` with `req.user.id` whenever the caller's role is TECHNICIAN, regardless of what the query string says, so a technician can't even ask for someone else's jobs by changing the URL.

## Job lifecycle, technician assignment, and overlap conflicts

### Prompt
"Jobs move through UNASSIGNED → ASSIGNED → EN_ROUTE → ON_SITE → COMPLETED, in that order, no skipping. A dispatcher can override at any step; a technician can only move a job they're currently assigned to. Completing a job requires a completion note and at least one part logged. Assigning a technician to a job must reject if their existing assignments overlap the new job's time window."

### What you got
An `allowedNext` map enforcing the transition order, a completion gate checking for a note and a non-empty parts list, and an `assignTechnicianToJob` function doing the overlap check with `SELECT ... FOR UPDATE` to avoid a race between two dispatchers assigning the same technician at the same moment.

### What you corrected
The overlap check initially compared windows with simple `>=`/`<=`, which meant a job ending at 11:00 and one starting at 11:00 counted as "overlapping" and got wrongly rejected. I had it rewritten as a half-open interval comparison (`a.start < b.end && b.start < a.end`), which is the standard fix for this class of bug and matches how people actually read a schedule — back-to-back jobs are fine, truly overlapping ones aren't.

## Search, filtering, pagination, and bulk-assign

### Prompt
"Add server-side search (customer name or address), filtering by status/technician/date/archived, sorting, and pagination to the jobs list endpoint — nothing should load the whole table into the client. Also add a bulk-assign endpoint that takes a list of job IDs and one technician, assigns them all, and reports per-job success or failure instead of failing the whole batch on one conflict."

### What you got
`jobsQuery.js` with the filtered/paginated list route and a bulk-assign route that loops the job IDs, running each one through the same `assignTechnicianToJob` function (and the same overlap check) inside its own transaction, collecting a `{jobId, success, message}` result per job.

### What you corrected
While writing up `docs/plan.md`, I'd described the bulk-assign feature as also rejecting a batch that mixes jobs from different dates, with a clear per-job error message for the mismatched ones. Re-reading the actual route to write that section honestly, I found there's no such check anywhere — only the overlap-conflict check runs, and it doesn't care what dates are involved. That's actually fine functionally (the overlap check is what actually prevents double-booking, independent of whether the jobs share a date), but the doc and a line of UI copy in the bulk-assign bar were both overstating what the server does. I corrected both to stop claiming a same-day rejection that doesn't exist, rather than bolting on a validation the goal didn't actually require.

## Dashboard aggregates and the 14-day chart

### Prompt
"Build a dispatcher dashboard: counts for scheduled-today, completed-today, running-late, and unassigned; a breakdown by status and by technician; and a 14-day series of jobs completed per day for a bar chart. Don't pull in a charting library — just give me the numbers and I'll draw it inline."

### What you got
A single `GET /api/dashboard` route computing all of the above, with the 14-day series zero-filled for days with no completions so the chart doesn't have gaps.

### What you corrected
"Running late" needed to be computed in application code rather than SQL, since lateness depends on comparing the job's scheduled window against the current time, not a stored flag — I had this pulled out into a shared `isLate()` helper in `utils/window.js` so the same logic also drives the alerts endpoint instead of two slightly different definitions of "late" living in two files.

## Running-late alerts with per-window dismissal

### Prompt
"Add a running-late alerts list for the dispatcher, with a dismiss button per job. But if a dispatcher dismisses an alert and then the job gets rescheduled to a new late time, the alert should come back — dismissing shouldn't silence a job forever, only that specific late window."

### What you got
An `alert_dismissals` table keyed by job, storing a `window_signature` (date + start time + duration) alongside the dismissal, and an alerts query that only excludes a job if its *current* window signature matches the one that was dismissed.

### What you corrected
Nothing needed fixing here — this is the one case where I deliberately asked for the trickier design (a signature instead of a boolean "dismissed" flag) up front, because I could see from the requirement that a plain boolean wouldn't survive a reschedule correctly.

## Seeding realistic demo data — the prompt that produced something wrong

### Prompt
"Write a seed script: 1 dispatcher, 4 technicians, and about 24 jobs spread across the last few days and the next week, covering every status, with realistic-looking Indian customer/address data. For jobs further along in the lifecycle, also log the status-change events they would have gone through to get there."

### What you got
A seed script that created the users and jobs correctly, and looped through the lifecycle steps for jobs that needed to show as EN_ROUTE or ON_SITE, inserting a `STATUS_CHANGE` event for each step.

### What you corrected — this is the one that was actually wrong
The generated loop hardcoded `old_value: 'ASSIGNED'` on every event it inserted, instead of tracking what the *previous* step in that same loop actually was. So a job seeded all the way to ON_SITE showed its timeline as "ASSIGNED → ON_SITE" directly, skipping EN_ROUTE in the audit trail, even though the job's current status correctly showed ON_SITE. I only caught this by actually looking at the rendered timeline on a seeded job (via a screenshot), not by reading the seed code — the bug was invisible in the data itself, only wrong in how it read back. I fixed it by introducing a `prev` variable that updates after each step, so the events now correctly read "ASSIGNED → EN_ROUTE" then "EN_ROUTE → ON_SITE", and re-checked the same job's timeline to confirm.

## Frontend scaffold and the shared job-detail page

### Prompt
"Scaffold a Vite + React frontend with react-router. One job-detail page shared by both roles — a dispatcher sees edit/archive/assign controls, a technician assigned to that job sees the status-advance and completion form, anyone else assigned-but-not-this-job sees a read-only view."

### What you got
`JobDetail.jsx` computing `isDispatcher`, `isAssignedToMe`, and a combined `canAct` flag that gates the status/parts/notes forms, with the assign/archive controls separately gated to dispatcher-only.

### What you corrected
No functional bug, but the "Clear filters" button on the jobs-list page (written in the same session) came back with a cramped one-liner — `onClick={() => updateFilter('q', '') || setFilters({...})}` — that worked but was hard to read at a glance. Since the brief says the code itself gets read for structure and readability, I had it split into a small named `clearFilters()` function instead of leaving the clever-but-opaque version in.

## Fixing the audit timeline's rendering gaps

### Prompt
"Render the job's event timeline — for a status change show old → new, for other event types show whatever detail they recorded, and show who did it."

### What you got
A `Timeline.jsx` that handled `STATUS_CHANGE` events and any event with a `detail` field.

### What you corrected
Looking at a rendered job's timeline, `PART_USED` events showed up as blank rows — they only set `newValue` (the part name), not `detail`, so neither branch in the original code matched them. Separately, a `COMPLETED` status change's "ASSIGNED → COMPLETED" text and its completion-note detail were rendering inline with no separation, reading as one run-on line. I had both fixed: a fallback branch that renders `newValue` when there's no `detail` and the event isn't a status change, and block-level spacing between the transition line and the detail line. Re-checked with another screenshot afterward to confirm both event types now render legibly.
