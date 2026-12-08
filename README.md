# Field Service Dispatch

A dispatcher assigns jobs to technicians without ever double-booking someone
into two places at once; technicians update their own job status from the
field; completing a job always leaves behind what was done and what parts it
took. Built for the BUSY Infotech take-home project assessment (Assignment
15).

See `SUBMISSION.md` for the live links, demo credentials and goal checklist,
and `docs/` for the architecture, schema, build plan, decisions and AI-prompt
log this assignment asks for.

## Stack

| Layer | What |
|---|---|
| Frontend | React (Vite), plain CSS, react-router-dom |
| Backend | Node.js, Express |
| Database | PostgreSQL, accessed with plain SQL via `pg` (no ORM — see `docs/decisions.md`) |
| Auth | JWT, bcrypt password hashes |

## Running it locally

You need Node.js 18+ and a PostgreSQL server.

```bash
# 1. Database
createdb dispatch
cd server
cp .env.example .env               # edit DATABASE_URL if your Postgres isn't on localhost:5432
npm install
npm run prisma:generate 2>/dev/null; true   # harmless no-op if you don't have this script name
node scripts/migrate.js            # applies db/schema.sql
node scripts/seed.js               # wipes + loads demo data, prints demo credentials
npm run dev                        # starts the API on :4000

# 2. Frontend (separate terminal)
cd web
cp .env.example .env               # VITE_API_URL, defaults to http://localhost:4000/api
npm install
npm run dev                        # starts the app on :5173
```

Open http://localhost:5173 and sign in with one of the demo accounts the
seed script prints (all passwords are `password123`):

| Role | Email |
|---|---|
| Dispatcher | `dispatcher@fielddispatch.test` |
| Technician | `arjun@fielddispatch.test` |

## Project layout

```
server/
  db/schema.sql        plain-SQL schema (see docs/schema.md)
  scripts/migrate.js   applies db/schema.sql
  scripts/seed.js      demo data
  src/
    routes/            one file per resource; jobs.js (CRUD/lifecycle) vs
                        jobsQuery.js (search/export/bulk-assign) — see
                        docs/decisions.md for why that's split
    services/          business logic shared across routes (the
                        assignment-conflict check, mainly)
    middleware/         auth + role enforcement
    utils/              scheduling-window math, the audit-event logger,
                        CSV writer
web/
  src/
    pages/              one per screen
    components/         shared UI pieces (badges, nav, timeline, chart)
    api.js              the only place that talks to the backend
docs/                   architecture.md, schema.md, plan.md, decisions.md,
                        ai-prompts.md — required by the assignment brief
```
