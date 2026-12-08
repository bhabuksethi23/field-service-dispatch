# Schema

Applied from `server/db/schema.sql` by `server/scripts/migrate.js`. Plain
SQL, no ORM — see `decisions.md`.

## Tables

### `users`
| Column | Type | Notes |
|---|---|---|
| id | serial, PK | |
| name | text | |
| email | text, unique | login identifier |
| password_hash | text | bcrypt |
| role | text | `CHECK IN ('DISPATCHER','TECHNICIAN')` |
| created_at | timestamptz | |

### `jobs`
| Column | Type | Notes |
|---|---|---|
| id | serial, PK | |
| customer_name, site_address, description | text | |
| priority | text | `CHECK IN ('LOW','MEDIUM','HIGH','EMERGENCY')` |
| scheduled_date | text (`'YYYY-MM-DD'`) | not a DATE column — see below |
| start_time | text (`'HH:MM'`, 24h) | not a TIME column — see below |
| estimated_duration | integer | minutes, `CHECK > 0` |
| status | text | `CHECK IN ('UNASSIGNED','ASSIGNED','EN_ROUTE','ON_SITE','COMPLETED')` |
| completion_note | text, nullable | set on completion |
| completed_at | timestamptz, nullable | denormalised — see below |
| archived | boolean | |
| created_at, updated_at | timestamptz | |

### `job_assignments`
| Column | Type | Notes |
|---|---|---|
| id | serial, PK | |
| job_id | int, FK → jobs | |
| technician_id | int, FK → users | |
| assigned_at | timestamptz | |
| unassigned_at | timestamptz, nullable | NULL = currently active |

### `parts_used`
| Column | Type | Notes |
|---|---|---|
| id | serial, PK | |
| job_id | int, FK → jobs | |
| part_name | text | |
| quantity | integer, `CHECK > 0` | |
| recorded_by_id | int, FK → users | |
| created_at | timestamptz | |

### `job_events` (append-only audit trail)
| Column | Type | Notes |
|---|---|---|
| id | serial, PK | |
| job_id | int, FK → jobs | |
| type | text | `CHECK IN ('CREATED','EDITED','STATUS_CHANGE','ASSIGNED','UNASSIGNED','PART_USED','NOTE','ARCHIVED','RESTORED')` |
| actor_id | int, FK → users, nullable | |
| old_value, new_value, detail | text, nullable | |
| created_at | timestamptz | |

### `alert_dismissals`
| Column | Type | Notes |
|---|---|---|
| job_id | int, PK, FK → jobs | one row per job, not one per dismissal event |
| dismissed_at | timestamptz | |
| dismissed_by_id | int, FK → users | |
| window_signature | text | `'{date}|{start_time}|{duration}'` at dismissal time |

## Relationships

- `users` → `job_assignments`, `parts_used`, `job_events`,
  `alert_dismissals`: **one-to-many** (a user can appear in many rows of
  each; each row points at exactly one user).
- `jobs` → `job_assignments`, `parts_used`, `job_events`: **one-to-many**.
- `jobs` ↔ `users` (technicians) is the one genuine **many-to-many**: a
  job can have several technicians, a technician can be on several jobs.
  It's modelled as an *explicit* join table (`job_assignments`) rather
  than a bare pivot, because the assignment itself carries data —
  `assigned_at` / `unassigned_at` — which is exactly the assignment
  history goal 9 asks for. An implicit many-to-many (just `job_id,
  technician_id`, nothing else) would have forced a parallel
  "assignment history" table right next to it anyway, so there was never
  really a simpler option here, just a worse one.
- `jobs` ↔ `alert_dismissals` is **one-to-one** — a job has at most one
  dismissal record, which gets overwritten (`ON CONFLICT ... DO UPDATE`)
  rather than accumulating a new row every time it's dismissed again.

## What's enforced by the database vs. the application?

**Database:** that a role is one of two values, a status is one of five,
a priority is one of four, a part quantity and a duration are positive,
every foreign key actually points somewhere, and an email is unique.
These are facts about a single row that are true no matter which code
path wrote it, so they belong where no application bug can ever bypass
them.

**Application:** everything that depends on *more than one row at once*
— the overlap check (depends on all of a technician's other active
assignments), the lifecycle order (depends on the job's current status
vs. the requested one), "at least one part before completing" (depends
on a count across another table), who's allowed to act on a job (depends
on the caller's identity and the assignment table). Postgres can
express some of this with triggers or exclusion constraints, but doing
it in the application meant every one of those rules could carry a
specific, user-facing error message ("already assigned to *this
other job*, which overlaps") instead of a generic constraint-violation
string — and it meant one place to read to understand a rule, not a
trigger body plus the application code that has to assume the trigger
exists.

The one place this is a real trade-off rather than a free lunch: the
overlap check is not race-proof against two *different* jobs being
assigned to the same technician in the same instant from two separate
requests (the `FOR UPDATE` lock on the job row prevents races on the
*same* job, not across jobs). At this app's real scale — one dispatcher
clicking buttons — that race never happens in practice. At real scale,
the fix is a Postgres exclusion constraint with `btree_gist` on
`(technician_id, during tsrange)`, which would catch it at the database
level regardless of application bugs. Noted here rather than built,
because building it meant switching `scheduled_date`/`start_time` to a
real `tsrange` column, which is exactly the DATE/TIME-column trade-off
`decisions.md` explains choosing against, for a race condition that
isn't this app's actual risk.

## What was deliberately denormalised?

`jobs.completed_at`. It's fully derivable from `job_events` (the
`STATUS_CHANGE` row where `new_value = 'COMPLETED'`), but the dashboard's
"completed per day, last 14 days" chart runs once on every dashboard
load, and `WHERE completed_at >= now() - interval '14 days' GROUP BY
completed_at::date` against an indexed column beats parsing it out of a
text-typed audit log every time. The cost is the usual denormalisation
cost: one more place that could, in principle, drift from the truth in
`job_events` if a future code path updated status without going through
the one status-change route. Worth it here because exactly one route
writes status changes.

## What would break first at 100x the data?

1. **The overlap-conflict query first.** `findConflict` pulls *every*
   active assignment for one technician and checks each one in a JS loop.
   That's fine at a dozen technicians with a handful of jobs each; at
   100x the jobs, a technician who's been on hundreds of jobs makes this
   a hundred-row fetch plus a hundred-iteration loop on every single
   assign — still probably milliseconds, but it's the first thing that
   stops being "obviously fine" and starts being worth a real look.
2. **Running-late and dashboard aggregates, right behind it.** Both pull
   every open (or every) job into Node and filter/compute in JavaScript
   (`isLate` in a `.filter()`, the alerts list the same way) rather than
   asking Postgres to do it. At 100x the jobs this becomes "pull
   thousands of rows across the network to throw most of them away,"
   where today it's "pull a few dozen." The fix is exactly what the
   `scheduled_date`/`start_time` design traded away: a real
   `scheduled_end timestamptz` generated column would let "running late"
   and the dashboard counts become indexed `WHERE` clauses instead of an
   application-side scan. That's the real cost of the string-columns
   decision in `decisions.md` — not a hypothetical, a specific query
   pattern that would need revisiting first.
3. **The job list's `ILIKE` search**, after that — a sequential scan over
   customer name and address once the table is large, fixable with a
   `pg_trgm` trigram index without changing the query at all.
4. **`STRING_AGG`-per-row subqueries** in the list/export queries (one
   correlated subquery per row to list a job's technicians) would want
   turning into a single aggregated join before the job count gets large
   enough for it to show up in a slow-query log.

None of these are reasons to doubt the current design *at this app's
actual scale* — a dispatch queue for a dozen technicians doing a few
hundred jobs a month — they're the specific things that would need to
change, and roughly the order they'd need changing in, well before the
system as a whole needed anything structural.
