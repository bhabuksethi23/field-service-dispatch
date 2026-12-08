const express = require('express');
const { query, withTransaction } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { isLate, windowSignature } = require('../utils/window');
const { logEvent } = require('../utils/events');

const router = express.Router();

// Goal 10: late jobs show up here; dismissing one is per-window (see
// AlertDismissal in docs/schema.md) so a reschedule that goes late again
// brings the alert back without us deleting anything.
router.get('/', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const { rows: openJobs } = await query(`SELECT * FROM jobs WHERE status != 'COMPLETED' AND archived = false`);
  const lateJobs = openJobs.filter((j) => isLate(j));
  if (lateJobs.length === 0) return res.json([]);

  const { rows: dismissals } = await query(
    `SELECT * FROM alert_dismissals WHERE job_id = ANY($1::int[])`,
    [lateJobs.map((j) => j.id)]
  );
  const dismissalByJob = Object.fromEntries(dismissals.map((d) => [d.job_id, d]));

  const active = lateJobs.filter((j) => {
    const d = dismissalByJob[j.id];
    return !d || d.window_signature !== windowSignature(j);
  });

  res.json(
    active.map((j) => ({
      id: j.id,
      customerName: j.customer_name,
      scheduledDate: j.scheduled_date,
      startTime: j.start_time,
      estimatedDuration: j.estimated_duration,
      status: j.status,
    }))
  );
});

router.post('/:jobId/dismiss', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const jobId = parseInt(req.params.jobId, 10);
  await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM jobs WHERE id = $1', [jobId]);
    const job = rows[0];
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    await client.query(
      `INSERT INTO alert_dismissals (job_id, dismissed_by_id, window_signature)
       VALUES ($1, $2, $3)
       ON CONFLICT (job_id) DO UPDATE SET dismissed_at = now(), dismissed_by_id = $2, window_signature = $3`,
      [jobId, req.user.id, windowSignature(job)]
    );
    await logEvent(client, { jobId, type: 'NOTE', actorId: req.user.id, detail: 'Dismissed the running-late alert.' });
    res.json({ ok: true });
  });
});

module.exports = router;
