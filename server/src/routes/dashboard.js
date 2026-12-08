const express = require('express');
const { query } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { isLate } = require('../utils/window');

const router = express.Router();

// Dispatcher-only: this is queue-wide information. A technician's "my day"
// equivalent is just their filtered job list. See docs/architecture.md.
router.get('/', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);

  const { rows: scheduledTodayRows } = await query(
    `SELECT COUNT(*)::int AS n FROM jobs WHERE scheduled_date = $1 AND archived = false`,
    [today]
  );
  const { rows: completedTodayRows } = await query(
    `SELECT COUNT(*)::int AS n FROM jobs WHERE status = 'COMPLETED' AND completed_at::date = $1::date`,
    [today]
  );
  const { rows: unassignedRows } = await query(
    `SELECT COUNT(*)::int AS n FROM jobs WHERE status = 'UNASSIGNED' AND archived = false`
  );
  const { rows: byStatusRows } = await query(
    `SELECT status, COUNT(*)::int AS n FROM jobs WHERE archived = false GROUP BY status`
  );
  const { rows: byTechRows } = await query(
    `SELECT u.name AS technician, COUNT(*)::int AS n
     FROM job_assignments ja
     JOIN users u ON u.id = ja.technician_id
     JOIN jobs j ON j.id = ja.job_id
     WHERE ja.unassigned_at IS NULL AND j.archived = false AND j.status != 'COMPLETED'
     GROUP BY u.name ORDER BY u.name`
  );
  const { rows: completedPerDayRows } = await query(
    `SELECT completed_at::date AS day, COUNT(*)::int AS n
     FROM jobs
     WHERE status = 'COMPLETED' AND completed_at >= now() - interval '14 days'
     GROUP BY completed_at::date`
  );

  // "Running late" is computed in JS (see utils/window.js) because the
  // window lives across two string columns plus a duration, not one
  // DATETIME the database can compare directly. At real scale this is the
  // first thing to move into SQL — see docs/schema.md.
  const { rows: openJobs } = await query(`SELECT * FROM jobs WHERE status != 'COMPLETED' AND archived = false`);
  const lateCount = openJobs.filter((j) => isLate(j)).length;

  const completedByDay = {};
  completedPerDayRows.forEach((r) => {
    completedByDay[r.day.toISOString().slice(0, 10)] = r.n;
  });
  const last14Days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    last14Days.push({ date: key, completed: completedByDay[key] || 0 });
  }

  res.json({
    headline: {
      scheduledToday: scheduledTodayRows[0].n,
      completedToday: completedTodayRows[0].n,
      runningLate: lateCount,
      unassigned: unassignedRows[0].n,
    },
    byStatus: byStatusRows,
    byTechnician: byTechRows,
    completedLast14Days: last14Days,
  });
});

module.exports = router;
