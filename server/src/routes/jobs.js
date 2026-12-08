const express = require('express');
const { query, withTransaction, pool } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logEvent } = require('../utils/events');
const { isLate, windowSignature } = require('../utils/window');
const {
  ConflictError,
  getJobOr404,
  activeAssignments,
  isTechnicianOnJob,
  assignTechnicianToJob,
} = require('../services/jobsService');

const router = express.Router();

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];
const EDITABLE_FIELDS = [
  ['customerName', 'customer_name'],
  ['siteAddress', 'site_address'],
  ['description', 'description'],
  ['priority', 'priority'],
  ['scheduledDate', 'scheduled_date'],
  ['startTime', 'start_time'],
  ['estimatedDuration', 'estimated_duration'],
];

function validateJobInput(body, { partial = false } = {}) {
  const errors = [];
  const get = (key) => body[key];

  const required = (key, label) => {
    if (!partial && (get(key) === undefined || get(key) === null || get(key) === '')) {
      errors.push(`${label} is required.`);
    }
  };

  required('customerName', 'Customer name');
  required('siteAddress', 'Site address');
  required('description', 'Description');
  required('scheduledDate', 'Scheduled date');
  required('startTime', 'Start time');
  required('estimatedDuration', 'Estimated duration');

  if (get('priority') !== undefined && !PRIORITIES.includes(get('priority'))) {
    errors.push(`Priority must be one of: ${PRIORITIES.join(', ')}.`);
  }
  if (get('scheduledDate') !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(get('scheduledDate'))) {
    errors.push('Scheduled date must be in YYYY-MM-DD format.');
  }
  if (get('startTime') !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(get('startTime'))) {
    errors.push('Start time must be in 24h HH:MM format.');
  }
  if (
    get('estimatedDuration') !== undefined &&
    (!Number.isInteger(get('estimatedDuration')) || get('estimatedDuration') <= 0)
  ) {
    errors.push('Estimated duration must be a positive whole number of minutes.');
  }
  return errors;
}

// The filtered/paginated list, CSV export and bulk-assign used to live
// here too; they moved to routes/jobsQuery.js once that side grew into its
// own concern. See docs/decisions.md.

router.get('/:id', requireAuth, async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const job = await getJobOr404(pool, jobId); // jobsService helpers expect a pg-client-shaped `{ query }` — pool has that
  if (!job) return res.status(404).json({ error: 'Job not found.' });

  if (req.user.role === 'TECHNICIAN' && !(await isTechnicianOnJob(pool, jobId, req.user.id))) {
    return res.status(403).json({ error: 'You can only view jobs assigned to you.' });
  }

  const assignments = await activeAssignments(pool, jobId);
  const { rows: parts } = await query(
    `SELECT p.*, u.name AS recorded_by_name FROM parts_used p
     JOIN users u ON u.id = p.recorded_by_id WHERE p.job_id = $1 ORDER BY p.created_at ASC`,
    [jobId]
  );
  const { rows: events } = await query(
    `SELECT e.*, u.name AS actor_name FROM job_events e
     LEFT JOIN users u ON u.id = e.actor_id WHERE e.job_id = $1 ORDER BY e.created_at ASC`,
    [jobId]
  );

  res.json({
    id: job.id,
    customerName: job.customer_name,
    siteAddress: job.site_address,
    description: job.description,
    priority: job.priority,
    scheduledDate: job.scheduled_date,
    startTime: job.start_time,
    estimatedDuration: job.estimated_duration,
    status: job.status,
    completionNote: job.completion_note,
    archived: job.archived,
    isLate: isLate(job),
    windowSignature: windowSignature(job),
    assignments: assignments.map((a) => ({
      technicianId: a.technician_id,
      technicianName: a.technician_name,
      technicianEmail: a.technician_email,
      assignedAt: a.assigned_at,
    })),
    partsUsed: parts.map((p) => ({
      id: p.id,
      partName: p.part_name,
      quantity: p.quantity,
      recordedBy: p.recorded_by_name,
      createdAt: p.created_at,
    })),
    timeline: events.map((e) => ({
      id: e.id,
      type: e.type,
      actor: e.actor_name,
      oldValue: e.old_value,
      newValue: e.new_value,
      detail: e.detail,
      createdAt: e.created_at,
    })),
  });
});

router.post('/', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const errors = validateJobInput(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  const b = req.body;
  await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO jobs (customer_name, site_address, description, priority, scheduled_date, start_time, estimated_duration)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [b.customerName, b.siteAddress, b.description, b.priority || 'MEDIUM', b.scheduledDate, b.startTime, b.estimatedDuration]
    );
    const job = rows[0];
    await logEvent(client, {
      jobId: job.id,
      type: 'CREATED',
      actorId: req.user.id,
      detail: `Job created for ${job.customer_name}.`,
    });
    res.status(201).json(job);
  });
});

router.put('/:id', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const errors = validateJobInput(req.body, { partial: true });
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
    const job = rows[0];
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    const sets = [];
    const params = [];
    const changes = [];
    for (const [bodyKey, column] of EDITABLE_FIELDS) {
      if (req.body[bodyKey] === undefined) continue;
      const oldVal = job[column];
      const newVal = req.body[bodyKey];
      if (String(oldVal) !== String(newVal)) {
        params.push(newVal);
        sets.push(`${column} = $${params.length}`);
        changes.push(`${bodyKey}: "${oldVal}" -> "${newVal}"`);
      }
    }
    if (!sets.length) return res.json(job);

    params.push(jobId);
    const { rows: updated } = await client.query(
      `UPDATE jobs SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`,
      params
    );
    await logEvent(client, {
      jobId,
      type: 'EDITED',
      actorId: req.user.id,
      detail: changes.join('; '),
    });
    res.json(updated[0]);
  });
});

router.post('/:id/archive', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE jobs SET archived = true, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Job not found.' });
    await logEvent(client, { jobId: rows[0].id, type: 'ARCHIVED', actorId: req.user.id });
    res.json(rows[0]);
  });
});

router.post('/:id/restore', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE jobs SET archived = false, updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Job not found.' });
    await logEvent(client, { jobId: rows[0].id, type: 'RESTORED', actorId: req.user.id });
    res.json(rows[0]);
  });
});

router.post('/:id/assign', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const { technicianId } = req.body || {};
  if (!technicianId) return res.status(400).json({ error: 'technicianId is required.' });

  try {
    await withTransaction(async (client) => {
      await assignTechnicianToJob(client, { jobId, technicianId, actorId: req.user.id });
      const job = await getJobOr404(client, jobId);
      res.json(job);
    });
  } catch (err) {
    if (err instanceof ConflictError) return res.status(409).json({ error: err.message });
    throw err;
  }
});

router.post('/:id/unassign', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const { technicianId } = req.body || {};
  if (!technicianId) return res.status(400).json({ error: 'technicianId is required.' });

  await withTransaction(async (client) => {
    const { rows: jobRows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
    const job = jobRows[0];
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    const { rows: assignmentRows } = await client.query(
      `SELECT * FROM job_assignments WHERE job_id = $1 AND technician_id = $2 AND unassigned_at IS NULL`,
      [jobId, technicianId]
    );
    const assignment = assignmentRows[0];
    if (!assignment) return res.status(404).json({ error: 'That technician is not currently assigned to this job.' });

    if (job.status === 'COMPLETED') {
      return res.status(409).json({ error: "Completed jobs keep their assignment history — it can't be changed." });
    }

    const { rows: remaining } = await client.query(
      `SELECT COUNT(*)::int AS n FROM job_assignments WHERE job_id = $1 AND unassigned_at IS NULL AND technician_id != $2`,
      [jobId, technicianId]
    );
    const isLastTechnician = remaining[0].n === 0;

    if (isLastTechnician && (job.status === 'EN_ROUTE' || job.status === 'ON_SITE')) {
      return res.status(409).json({
        error: 'This is the only technician on a job already in progress. Assign a replacement before removing them.',
      });
    }

    await client.query(`UPDATE job_assignments SET unassigned_at = now() WHERE id = $1`, [assignment.id]);

    if (isLastTechnician && job.status === 'ASSIGNED') {
      await client.query(`UPDATE jobs SET status = 'UNASSIGNED', updated_at = now() WHERE id = $1`, [jobId]);
    }

    const { rows: techRows } = await client.query('SELECT name FROM users WHERE id = $1', [technicianId]);
    await logEvent(client, {
      jobId,
      type: 'UNASSIGNED',
      actorId: req.user.id,
      oldValue: techRows[0]?.name,
      detail: `Removed ${techRows[0]?.name} from this job.`,
    });

    const updatedJob = await getJobOr404(client, jobId);
    res.json(updatedJob);
  });
});

// Advances a job through its lifecycle. Allowed by a dispatcher (who can
// act on every job) or by a technician actively assigned to this one job —
// never any other technician. See docs/decisions.md for why dispatchers
// keep override access here instead of it being technician-only.
router.post('/:id/status', requireAuth, async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const { action, completionNote } = req.body || {};
  if (!['EN_ROUTE', 'ON_SITE', 'COMPLETED'].includes(action)) {
    return res.status(400).json({ error: 'action must be one of EN_ROUTE, ON_SITE, COMPLETED.' });
  }

  await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
    const job = rows[0];
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    if (req.user.role === 'TECHNICIAN' && !(await isTechnicianOnJob(client, jobId, req.user.id))) {
      return res.status(403).json({ error: 'You can only act on jobs assigned to you.' });
    }

    const allowedNext = { ASSIGNED: 'EN_ROUTE', EN_ROUTE: 'ON_SITE', ON_SITE: 'COMPLETED' };
    const expectedAction = allowedNext[job.status];
    if (expectedAction !== action) {
      return res.status(409).json({
        error: `Cannot move this job from ${job.status} to ${action}. ${
          expectedAction
            ? `The next valid step is ${expectedAction}.`
            : 'This job has no valid next step (it may be Unassigned or already Completed).'
        }`,
      });
    }

    if (action === 'COMPLETED') {
      if (!completionNote || !completionNote.trim()) {
        return res.status(400).json({ error: 'A completion note is required to complete a job.' });
      }
      const { rows: partRows } = await client.query(
        'SELECT COUNT(*)::int AS n FROM parts_used WHERE job_id = $1',
        [jobId]
      );
      if (partRows[0].n === 0) {
        return res.status(400).json({ error: 'At least one part used must be recorded before completing a job.' });
      }
    }

    const setCompletedAt = action === 'COMPLETED' ? ', completed_at = now()' : '';
    const setNote = action === 'COMPLETED' ? ', completion_note = $2' : '';
    const params = action === 'COMPLETED' ? [jobId, completionNote.trim()] : [jobId];

    const { rows: updated } = await client.query(
      `UPDATE jobs SET status = '${action}', updated_at = now()${setCompletedAt}${setNote} WHERE id = $1 RETURNING *`,
      params
    );

    await logEvent(client, {
      jobId,
      type: 'STATUS_CHANGE',
      actorId: req.user.id,
      oldValue: job.status,
      newValue: action,
      detail: action === 'COMPLETED' ? `Completed: ${completionNote.trim()}` : null,
    });

    res.json(updated[0]);
  });
});

router.post('/:id/parts', requireAuth, async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const { partName, quantity } = req.body || {};
  if (!partName || !partName.trim() || !Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({ error: 'partName and a positive integer quantity are required.' });
  }

  await withTransaction(async (client) => {
    const job = await getJobOr404(client, jobId);
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    if (req.user.role === 'TECHNICIAN' && !(await isTechnicianOnJob(client, jobId, req.user.id))) {
      return res.status(403).json({ error: 'You can only act on jobs assigned to you.' });
    }
    if (job.status === 'COMPLETED') {
      return res.status(409).json({ error: 'Cannot add parts to a job that is already completed.' });
    }

    const { rows } = await client.query(
      `INSERT INTO parts_used (job_id, part_name, quantity, recorded_by_id) VALUES ($1,$2,$3,$4) RETURNING *`,
      [jobId, partName.trim(), quantity, req.user.id]
    );
    await logEvent(client, {
      jobId,
      type: 'PART_USED',
      actorId: req.user.id,
      newValue: `${partName.trim()} x${quantity}`,
    });
    res.status(201).json(rows[0]);
  });
});

router.post('/:id/notes', requireAuth, async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const { text } = req.body || {};
  if (!text || !text.trim()) return res.status(400).json({ error: 'Note text is required.' });

  await withTransaction(async (client) => {
    const job = await getJobOr404(client, jobId);
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    if (req.user.role === 'TECHNICIAN' && !(await isTechnicianOnJob(client, jobId, req.user.id))) {
      return res.status(403).json({ error: 'You can only act on jobs assigned to you.' });
    }

    await logEvent(client, { jobId, type: 'NOTE', actorId: req.user.id, detail: text.trim() });
    res.status(201).json({ ok: true });
  });
});

module.exports = router;
