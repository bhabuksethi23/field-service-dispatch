# Plan

## How the work was split into sessions

Roughly nine sessions, aimed at the suggested ~2 hours/day over the week
rather than a couple of marathon days — partly because that's genuinely
how much time there was around classes, and partly because the brief is
explicit that documenting as you go beats typing for twelve hours
straight.

| # | Session | Focus |
|---|---|---|
| 1 | Schema + backend scaffold | Design the data model, set up the project — hit the Prisma/sandbox networking wall here, switched to plain SQL (see `decisions.md`) |
| 2 | Auth | Login, JWT, role middleware, technician-account creation |
| 3 | Jobs core | Create/edit/archive/restore, the lifecycle state machine, assignment + the overlap conflict check, parts, notes, the audit-event logger |
| 4 | Jobs reporting | Server-side search/filter/sort/pagination, bulk-assign, CSV export — split into its own route file partway through (`decisions.md`) |
| 5 | Dashboard + alerts | Headline counts, breakdowns, the 14-day chart data; running-late detection and per-window dismissal |
| 6 | Seed data + backend hardening | Demo data covering every status and a couple of deliberately-late jobs; manual pass through every endpoint with curl before touching the frontend at all |
| 7 | Frontend: auth, nav, dashboard | Login page, role-based routing, the nav shell, the dashboard page and its chart |
| 8 | Frontend: dispatch queue + job detail | The biggest UI session — list/filter/sort/paginate, bulk-assign, CSV download, the job detail page with all its role-gated actions, the timeline |
| 9 | Frontend: technician view, alerts, technicians page, docs | "My Jobs," the alerts page, technician-account management, then these five files and `SUBMISSION.md` |

Deployment (Supabase → Render → Vercel, in that order per the brief) is
the step after this plan was written — walked through in the README/
submission notes, done last so there was something real to deploy by
the time it happened rather than an empty schema.

## What order, and why

Backend before frontend, and within the backend, state-changing logic
before reporting/read logic, for the same reason: every one of the ten
goals' *hard* parts — the overlap check, the lifecycle rules, the
completion gate, the audit trail, the alert-dismissal behaviour — is a
server-side rule. Goal 1 says the difference between roles "must be
enforced on the server, not just hidden in the interface," so building
a UI before those rules existed would have meant either a UI with
nothing real behind its buttons, or building the rules twice. Testing
every endpoint by hand with curl before writing a single React
component (end of session 6) meant the frontend sessions were "build a
form that calls an endpoint I already trust," not "build a form and
debug the API through it."

Within the frontend: shared plumbing (auth, routing, nav) before any
real page, then the page with the most server-side behaviour to surface
(the dispatch queue, then job detail) before the simpler ones (My Jobs
reuses the queue's own list logic almost entirely; Alerts and
Technicians are both close to a single table plus a form).

## Estimated vs. actual

Closest to the estimate: sessions 2, 5, and 7 — auth, dashboard/alerts,
and the frontend shell were all close to "about an hour, maybe a bit
more," and landed there.

Furthest off: session 1 and session 8.

- **Session 1** was budgeted as the shortest session (just a schema and
  some scaffolding) and ended up one of the longest, entirely because of
  the Prisma detour. The schema design itself took the expected ~20
  minutes; working out that the engine-binary fetch was a sandbox
  networking restriction and not something fixable with a flag, then
  redoing the same schema as plain SQL, took closer to an hour on top of
  that.
- **Session 8** was budgeted as "a big session" and still ran long — the
  job detail page has five independent-but-adjacent concerns on one
  screen (edit, assign, status, parts, notes) and getting the
  role-gating right for each one (what a dispatcher sees vs. an assigned
  technician vs. an unassigned technician) took more back-and-forth
  against the actual API responses than expected, mostly in the
  "complete a job" flow, where the UI needed to mirror the server's own
  gate (note + at least one part) closely enough that the error shows up
  before a submit, not as a 400 after one.

## What got cut

Nothing from the ten required goals — all ten are built and exercised by
hand (see `SUBMISSION.md`'s checklist). What didn't happen:

- **Every stretch idea.** None were started; the ten goals plus proper
  documentation filled the time budget on their own.
- **Real-time updates.** Noted in `architecture.md` as a deliberate scope
  cut rather than something run out of time for, but it's worth being
  honest that if there *had* been another session, this is likely what
  it would have gone to.
- **An explicit same-day check on bulk-assign.** Goal 7 describes the
  workflow as selecting "several unassigned jobs scheduled for one day,"
  which read as describing the normal use case rather than a rule the
  server has to police — the per-job overlap check already catches the
  only thing that would actually make a cross-day batch wrong (the
  technician being double-booked), and it does that regardless of
  whether the jobs share a date. So neither the client nor the server
  block a dispatcher from selecting jobs across two different days; the
  UI just flags it ("multiple dates") as a heads-up. Decided this was a
  reasonable reading rather than a cut corner, but flagging it here
  since it's exactly the kind of boundary a reviewer might read the goal
  differently on.
