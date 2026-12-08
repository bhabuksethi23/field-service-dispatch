# Decisions

## Decision 1

- **Chose:** Plain SQL via `pg` (node-postgres), with migrations as a
  single `db/schema.sql` applied by a small script.
- **Rejected:** Prisma as the ORM/migration tool.
- **Why:** Started the project with Prisma — the schema in this repo's
  history actually began life as a `schema.prisma` file. Running the
  first migration failed: `prisma migrate dev` needs to download a
  platform-specific "schema engine" binary from `binaries.prisma.sh`
  on first use, and the sandbox this was built in only allows outbound
  traffic to a short allowlist (npm registry, GitHub) — that host isn't
  on it, so every attempt failed with a 403 from the network's own
  proxy, not from Prisma itself. `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1`
  (Prisma's own suggested workaround) didn't help, because the problem
  was never the checksum — it was that the binary itself can't be
  fetched at all.
  Rather than lose more time fighting a sandbox networking restriction,
  switched to `pg` directly: pure JavaScript, no native binary to fetch,
  nothing to install beyond what npm already serves. It also meant every
  query is something I wrote and can point at directly rather than
  something Prisma's query engine generated — which matters a lot for
  "can you explain why this works" three weeks from now.
- **Later reversed:** This *is* the reversal — see above. Kept note of
  it here instead of quietly rewriting history, because "the tool I
  wanted didn't work in this environment, here's what I did instead" is
  a completely normal engineering day, and the brief specifically asks
  for decisions including ones that got walked back.

## Decision 2

- **Chose:** Store `scheduled_date` and `start_time` as plain strings
  (`'YYYY-MM-DD'`, `'HH:MM'`) rather than a `DATE`/`TIME` column, and only
  combine them into a real JS `Date` at the moment a window needs
  comparing (`utils/window.js`).
- **Rejected:** A `DATE` + `TIME` (or a single `TIMESTAMPTZ`) column pair,
  read back through `pg`'s automatic type conversion.
- **Why:** `pg` returns a `DATE` column as a JS `Date` object set to UTC
  midnight by default, and this app has no timezone requirement at all —
  every job happens in one place, at a time the dispatcher and technician
  both read the same way. Every real bug I've hit with that combination
  before has been the exact same shape: a date that's correct in the
  database shows up as the previous day once it round-trips through a
  JS `Date` in a timezone behind UTC. Rather than carry that risk (and
  the node-postgres type-parser configuration needed to avoid it) for a
  field that's never compared against "now" directly — only ever against
  another job's window, as plain values — storing it as a string and
  parsing deliberately, exactly once, in one function, felt safer than
  it sounds. `windowRange()` in `utils/window.js` is the only place a
  `Date` object for a job's window gets constructed anywhere in the
  codebase.

## Decision 3

- **Chose:** An explicit `job_assignments` join table with its own
  `assigned_at`/`unassigned_at` columns, rather than Prisma-style
  implicit many-to-many or a bare `(job_id, technician_id)` pivot.
- **Rejected:** Deleting a row when a technician is unassigned, with a
  separate `job_events` entry as the only record that it happened.
- **Why:** Goal 9 asks for "every technician assignment and unassignment"
  in the timeline, and goal 5 asks for the overlap check against a
  technician's *other active* assignments. Both need to answer "is this
  technician currently on this job" cheaply (`unassigned_at IS NULL`)
  without reconstructing it by replaying every event in order. Keeping
  the row and setting `unassigned_at` rather than deleting it means the
  assignment table itself is already the history goal 9 wants, and
  `job_events` just needs to log *that* an unassignment happened and by
  whom, not try to be the sole source of truth for current state too.

## Decision 4

- **Chose:** Let a dispatcher advance a job's status (En Route → On Site
  → Completed) on any job, not only the assigned technician.
- **Rejected:** Restricting status advancement strictly to the assigned
  technician, with the dispatcher limited to assigning/unassigning and
  editing job details.
- **Why:** The brief says "the assigned technician advances the job,"
  which reads as describing the normal path, not necessarily forbidding
  anyone else. Goal 1 separately says a dispatcher "can see and act on
  every job" with no carve-out for status. In practice, a technician
  without the app open, a phone that died, or a job being closed out
  after the fact over a phone call to the office are all things a real
  dispatch office deals with constantly — and without an override, any
  of those would leave a job stuck with no way to progress it except
  editing the database directly. The access check
  (`requireAuth` + the inline role check in `routes/jobs.js`'s
  `/status` handler) allows `DISPATCHER` unconditionally and
  `TECHNICIAN` only when actively assigned to that specific job, so a
  technician still can't touch anyone else's job — the override only
  widens the dispatcher's existing "can act on every job" authority,
  it doesn't narrow the technician restriction goal 1 asks for.

## Decision 5

- **Chose:** Split the jobs routes into `routes/jobs.js` (create, edit,
  archive/restore, assign/unassign, status, parts, notes — the
  "commands") and `routes/jobsQuery.js` (the filtered list, CSV export,
  bulk-assign — the "reads and reports"), mounted on the same `/api/jobs`
  base path.
- **Rejected:** One `jobs.js` file with all eleven-odd routes in it.
- **Why:** It started as one file, and by the time the filtered list,
  export, and bulk-assign were added alongside the lifecycle routes it
  was over 300 lines mixing two genuinely different concerns: things
  that change one job's state, and things that read or summarise many
  jobs at once. They also have different route-ordering constraints
  that matter (`GET /export` has to be registered before `GET /:id`, or
  Express treats `"export"` as an id) — keeping that ordering concern
  isolated to one small file made it easier to reason about instead of
  scrolling past unrelated handlers to find where it needed to go.

## Decision 6

- **Chose:** Alert dismissal is one row per job (`alert_dismissals`,
  `job_id` as the primary key) holding a `window_signature` — not a
  boolean `dismissed` flag on the job, and not a log of every dismiss
  event.
- **Rejected:** A `jobs.alert_dismissed boolean` column, cleared
  automatically whenever the job's window is edited.
- **Why:** Goal 10's exact rule — dismiss, then the alert comes back
  only if the window changes *and* passes again while still not
  Completed — needs to know not just *that* it was dismissed but
  *for which window*. A boolean would need something else (an edit
  handler reaching into the alert logic to flip it back to `false`,
  every time a job's date/time/duration changes) to get the "comes back
  after a reschedule" behaviour right, which means the rule lives in two
  places that both have to agree with each other. Storing the signature
  means the edit route doesn't need to know alerts exist at all — the
  alerts read path just compares "signature it was dismissed for" against
  "job's current signature" and the right thing happens automatically.
  Checked this by hand: dismissed a late job, edited its start time,
  watched it reappear in `GET /alerts` without touching the dismissal
  row.
