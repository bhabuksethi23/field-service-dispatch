// Read/reporting side of the jobs API: the filtered list, the CSV export,
// and bulk-assign (which is really "assign, run N times, report per job").
// Split out from routes/jobs.js (which is create/edit/lifecycle) once this
// side grew past a couple of routes — see docs/decisions.md and docs/plan.md.
// Mounted on the same /api/jobs base path as jobs.js, registered first, so
// its literal paths (/, /export, /bulk-assign) are matched before jobs.js's
// /:id would otherwise swallow them.
const express = require('express');
const { query, withTransaction } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { isLate } = require('../utils/window');
const { toCsv } = require('../utils/csv');
const { ConflictError, assignTechnicianToJob } = require('../services/jobsService');

const router = express.Router();

// ---- Server-side search / filter / sort / pagination -----------------
// Deliberately does not SELECT * and filter in JS — see docs/architecture.md.
router.get('/', requireAuth, async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 20));
  const offset = (page - 1) * pageSize;

  const where = [];
  const params = [];
  const push = (clause, value) => {
    params.push(value);
    where.push(clause.replace('?', `$${params.length}`));
  };

  // A technician's query is forced to their own id no matter what the
  // client sends — the enforcement goal 1 asks for, not a UI convention.
  if (req.user.role === 'TECHNICIAN') {
    push(
      `EXISTS (SELECT 1 FROM job_assignments ja WHERE ja.job_id = j.id AND ja.technician_id = ? AND ja.unassigned_at IS NULL)`,
      req.user.id
    );
  } else if (req.query.technicianId) {
    push(
      `EXISTS (SELECT 1 FROM job_assignments ja WHERE ja.job_id = j.id AND ja.technician_id = ? AND ja.unassigned_at IS NULL)`,
      parseInt(req.query.technicianId, 10)
    );
  }

  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    where.push(`(j.customer_name ILIKE $${params.length} OR j.site_address ILIKE $${params.length})`);
  }
  if (req.query.status) {
    push('j.status = ?', req.query.status);
  }
  if (req.query.date) {
    push('j.scheduled_date = ?', req.query.date);
  }

  const archivedParam = req.query.archived || 'false';
  if (archivedParam === 'false') where.push('j.archived = false');
  else if (archivedParam === 'true') where.push('j.archived = true');
  // archivedParam === 'all' -> no filter

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const sortColumn = { scheduledDate: 'j.scheduled_date', priority: 'priority_rank', status: 'j.status' }[
    req.query.sort
  ] || 'j.scheduled_date';
  const dir = req.query.dir === 'desc' ? 'DESC' : 'ASC';

  const countResult = await query(`SELECT COUNT(*)::int AS total FROM jobs j ${whereSql}`, params);
  const total = countResult.rows[0]?.total || 0;

  const dataSql = `
    SELECT j.*,
      CASE j.priority WHEN 'LOW' THEN 1 WHEN 'MEDIUM' THEN 2 WHEN 'HIGH' THEN 3 WHEN 'EMERGENCY' THEN 4 END AS priority_rank,
      (SELECT STRING_AGG(u.name, ', ' ORDER BY u.name)
         FROM job_assignments ja JOIN users u ON u.id = ja.technician_id
         WHERE ja.job_id = j.id AND ja.unassigned_at IS NULL) AS technician_names
    FROM jobs j
    ${whereSql}
    ORDER BY ${sortColumn} ${dir}, j.start_time ASC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `;
  const { rows } = await query(dataSql, [...params, pageSize, offset]);

  const data = rows.map((j) => ({
    id: j.id,
    customerName: j.customer_name,
    siteAddress: j.site_address,
    description: j.description,
    priority: j.priority,
    scheduledDate: j.scheduled_date,
    startTime: j.start_time,
    estimatedDuration: j.estimated_duration,
    status: j.status,
    archived: j.archived,
    technicianNames: j.technician_names,
    isLate: isLate(j),
  }));

  res.json({ data, total, page, pageSize });
});

// Must be registered before jobs.js's GET /:id, or Express would try to
// parse "export" as an id.
router.get('/export', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const date = req.query.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'A date in YYYY-MM-DD format is required, e.g. ?date=2026-12-10.' });
  }

  const { rows } = await query(
    `SELECT j.*,
       (SELECT STRING_AGG(u.name, ', ' ORDER BY u.name)
          FROM job_assignments ja JOIN users u ON u.id = ja.technician_id
          WHERE ja.job_id = j.id AND ja.unassigned_at IS NULL) AS technician_names
     FROM jobs j
     WHERE j.scheduled_date = $1 AND j.archived = false
     ORDER BY j.start_time ASC`,
    [date]
  );

  const csv = toCsv(rows, [
    { label: 'Customer', get: (r) => r.customer_name },
    { label: 'Site Address', get: (r) => r.site_address },
    { label: 'Technician(s)', get: (r) => r.technician_names || 'Unassigned' },
    { label: 'Date', get: (r) => r.scheduled_date },
    { label: 'Start Time', get: (r) => r.start_time },
    { label: 'Duration (min)', get: (r) => r.estimated_duration },
    { label: 'Status', get: (r) => r.status },
  ]);

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="dispatch-sheet-${date}.csv"`);
  res.send(csv);
});

router.post('/bulk-assign', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const { jobIds, technicianId } = req.body || {};
  if (!Array.isArray(jobIds) || jobIds.length === 0 || !technicianId) {
    return res.status(400).json({ error: 'jobIds (non-empty array) and technicianId are required.' });
  }

  const results = [];
  for (const jobId of jobIds) {
    try {
      // Each job's assignment is its own small transaction: one job
      // failing must not undo a job that already succeeded earlier in
      // the batch, and one that fails shouldn't block the ones after it.
      const technician = await withTransaction((client) =>
        assignTechnicianToJob(client, { jobId, technicianId, actorId: req.user.id })
      );
      results.push({ jobId, success: true, message: `Assigned to ${technician.name}.` });
    } catch (err) {
      if (err instanceof ConflictError) {
        results.push({ jobId, success: false, message: err.message });
      } else {
        console.error(err);
        results.push({ jobId, success: false, message: 'Unexpected server error.' });
      }
    }
  }

  res.json({
    results,
    succeeded: results.filter((r) => r.success).length,
    failed: results.filter((r) => !r.success).length,
  });
});

module.exports = router;
