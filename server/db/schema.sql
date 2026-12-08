-- Field Service Dispatch — schema (plain SQL, applied by scripts/migrate.js).
-- See docs/schema.md for the reasoning behind every choice here.
--
-- This file lives under prisma/ only because that's where it was first
-- sketched (we started with Prisma — see docs/decisions.md for why that
-- got reversed). It has nothing to do with Prisma anymore.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('DISPATCHER', 'TECHNICIAN')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  id                 SERIAL PRIMARY KEY,
  customer_name      TEXT NOT NULL,
  site_address       TEXT NOT NULL,
  description        TEXT NOT NULL,
  priority           TEXT NOT NULL DEFAULT 'MEDIUM'
                        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'EMERGENCY')),

  -- Plain strings, not DATE/TIME columns — see docs/decisions.md.
  scheduled_date     TEXT NOT NULL,   -- 'YYYY-MM-DD'
  start_time         TEXT NOT NULL,   -- 'HH:MM', 24h
  estimated_duration INTEGER NOT NULL CHECK (estimated_duration > 0), -- minutes

  status             TEXT NOT NULL DEFAULT 'UNASSIGNED'
                        CHECK (status IN ('UNASSIGNED', 'ASSIGNED', 'EN_ROUTE', 'ON_SITE', 'COMPLETED')),
  completion_note    TEXT,
  -- Denormalised: set the moment status flips to COMPLETED, purely so the
  -- 14-day "completed per day" dashboard chart is one indexed range query
  -- instead of a scan of job_events. See docs/schema.md.
  completed_at       TIMESTAMPTZ,

  archived           BOOLEAN NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jobs_scheduled_date ON jobs (scheduled_date);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status);
CREATE INDEX IF NOT EXISTS idx_jobs_archived ON jobs (archived);

-- Explicit join table, not just a jobs<->users pivot with no columns of its
-- own — assigned_at / unassigned_at IS the assignment history goal 9 asks
-- for. See docs/decisions.md.
CREATE TABLE IF NOT EXISTS job_assignments (
  id            SERIAL PRIMARY KEY,
  job_id        INTEGER NOT NULL REFERENCES jobs(id),
  technician_id INTEGER NOT NULL REFERENCES users(id),
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  unassigned_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_assignments_tech_active ON job_assignments (technician_id, unassigned_at);
CREATE INDEX IF NOT EXISTS idx_assignments_job_active ON job_assignments (job_id, unassigned_at);

CREATE TABLE IF NOT EXISTS parts_used (
  id             SERIAL PRIMARY KEY,
  job_id         INTEGER NOT NULL REFERENCES jobs(id),
  part_name      TEXT NOT NULL,
  quantity       INTEGER NOT NULL CHECK (quantity > 0),
  recorded_by_id INTEGER NOT NULL REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parts_job ON parts_used (job_id);

-- Append-only audit trail. The application layer never issues an UPDATE or
-- DELETE against this table — see docs/architecture.md.
CREATE TABLE IF NOT EXISTS job_events (
  id         SERIAL PRIMARY KEY,
  job_id     INTEGER NOT NULL REFERENCES jobs(id),
  type       TEXT NOT NULL CHECK (type IN (
                'CREATED', 'EDITED', 'STATUS_CHANGE', 'ASSIGNED', 'UNASSIGNED',
                'PART_USED', 'NOTE', 'ARCHIVED', 'RESTORED'
              )),
  actor_id   INTEGER REFERENCES users(id),
  old_value  TEXT,
  new_value  TEXT,
  detail     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_job ON job_events (job_id, created_at);

-- One row per job: the window it was last dismissed *for*. If the job's
-- window changes later, window_signature stops matching, so a late job
-- resurfaces without us ever deleting a dismissal. See docs/decisions.md.
CREATE TABLE IF NOT EXISTS alert_dismissals (
  job_id           INTEGER PRIMARY KEY REFERENCES jobs(id),
  dismissed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  dismissed_by_id  INTEGER NOT NULL REFERENCES users(id),
  window_signature TEXT NOT NULL
);
