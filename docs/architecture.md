# Architecture

## What are the moving pieces, and how do they talk to each other?

Three pieces:

1. **Browser-side app** (`web/`) — a React single-page app. It holds no
   business logic beyond form validation for a faster error message than
   round-tripping to the server; every rule that actually matters (role
   checks, the overlap check, the lifecycle order, the completion gate) is
   re-checked server-side regardless of what the browser already validated.
2. **API server** (`server/`) — a single Express process. It's a thin HTTP
   layer over a `services/` folder (right now just `jobsService.js`) that
   holds the logic more than one route needs, over a `db.js` connection
   pool. There's no separate "domain layer" beyond that — the app is small
   enough that routes calling the pool directly, with one shared service
   for the one piece of logic two different routes both need, was the
   right amount of structure. A bigger app would earn a real
   repository/service split; this one would just have empty-feeling
   wrapper classes.
3. **PostgreSQL** — one schema, no caching layer, no queue. See
   `schema.md` for the tables.

The browser talks to the server over a JSON REST API (`/api/...`), bearer
JWT in the `Authorization` header. The server talks to Postgres over a
plain `pg` connection pool — no ORM (see `decisions.md` for why that
changed mid-build).

Nothing else runs: no background workers, no scheduled jobs. "Running
late" is computed on read (`utils/window.js`), not by a cron job that
flips a status column — see `schema.md`'s answer on what breaks first at
scale for where that stops being free.

## Where does each piece run?

- **Browser-side app**: static files, built by Vite, served from Vercel
  (or any static host — it's just HTML/CSS/JS with no server-side
  rendering).
- **API server**: a single long-running Node process on Render's free web
  service tier.
- **Database**: Supabase's hosted Postgres (free tier).

Nothing shares a machine with anything else. The server is stateless
(no sessions, no in-memory job queue) so it would scale horizontally
without any code change if it ever needed to — the only state is in
Postgres.

## Request path for one representative action, end to end

**A dispatcher assigns a technician to a job**, from click to database and
back:

1. Browser: `JobDetail.jsx`'s assign dropdown calls `api.assignJob(jobId,
   technicianId)`, which is `POST /api/jobs/:id/assign` with a JSON body
   and the dispatcher's bearer token.
2. Express: `requireAuth` verifies the JWT and attaches `req.user`.
   `requireRole('DISPATCHER')` rejects anything else with 403 before the
   route body even runs.
3. `routes/jobs.js`'s handler opens a transaction (`withTransaction`) and
   calls `jobsService.assignTechnicianToJob`.
4. That function: locks the job row (`SELECT ... FOR UPDATE`, so two
   simultaneous assign attempts on the *same* job can't race each other),
   confirms the job isn't archived, confirms the technician exists and
   isn't already on this job, then calls `findConflict` — one query for
   the technician's other active assignments, joined to their jobs, then
   an in-memory overlap check (`windowsOverlap`) against each one.
5. If there's a conflict, it throws `ConflictError` with a human-readable
   message (which job, which window); the route catches that specific
   error type and returns it as a 409. Any other thrown error is a real
   bug and becomes a generic 500 — the client only ever sees a
   human-readable message for the errors that are expected parts of the
   domain, never a stack trace.
6. On success: an `INSERT` into `job_assignments`, an `UPDATE` on `jobs`
   if the status needs to move from Unassigned to Assigned, and a row in
   `job_events` via the one shared `logEvent` helper — all inside the
   same transaction, so a crash partway through can't leave the job
   "assigned" with no audit row for it, or vice versa.
7. Transaction commits; the route re-fetches the full job and returns it.
8. Browser: the page re-fetches the job (`load()`) rather than trying to
   merge the response into local state — simpler, and the response is
   small enough that re-fetching is not a real cost.

## What did we decide not to build?

- **Public sign-up.** There's one dispatcher account and dispatchers
  create technician accounts (`POST /api/users`). A real product would
  need invite flows, password resets, maybe SSO; none of that is what
  this assignment is testing, and building it would have eaten hours
  better spent on the ten actual goals.
- **Real-time updates (WebSockets/polling the job list).** The nav alert
  badge polls every 30 seconds as a small nod to "dispatchers should
  notice something changed," but the job list and job detail pages are
  request-on-navigation. Two dispatchers editing the same job at the same
  moment would need a refresh to see each other's change. Fine for a
  tool used by a small team sharing one screen most of the day; the
  `FOR UPDATE` row lock still prevents actual data corruption, it just
  doesn't push the update to an idle tab.
- **Technician self-registration or profile editing.** Out of scope for
  the ten goals.
- **Retrying/undoing a bulk-assign batch as one unit.** Each job in a
  bulk-assign either succeeds or fails on its own (that's goal 7's own
  requirement); there's no "undo the whole batch" button. If a dispatcher
  bulk-assigns ten jobs and only sees the mistake from the per-job
  results, fixing it is: open the job, unassign, reassign. One more
  screen's worth of work that didn't feel worth it for a rare case.
- **A full-text search engine for the job list.** `ILIKE` on two columns
  is plenty for the volumes a dispatch queue like this actually has; see
  `schema.md` for where that stops being true.
