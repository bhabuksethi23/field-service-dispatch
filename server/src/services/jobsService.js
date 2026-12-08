// Shared job logic used by more than one route — mainly so the single-job
// assign endpoint and the bulk-assign endpoint run through exactly one
// implementation of the conflict check, instead of two copies that could
// quietly drift apart.
const { windowRange, windowsOverlap, jobWindow } = require('../utils/window');
const { logEvent } = require('../utils/events');

class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.code = 'CONFLICT';
  }
}

async function getJobOr404(client, jobId) {
  const { rows } = await client.query('SELECT * FROM jobs WHERE id = $1', [jobId]);
  return rows[0] || null;
}

async function activeAssignments(client, jobId) {
  const { rows } = await client.query(
    `SELECT ja.*, u.name AS technician_name, u.email AS technician_email
     FROM job_assignments ja JOIN users u ON u.id = ja.technician_id
     WHERE ja.job_id = $1 AND ja.unassigned_at IS NULL
     ORDER BY ja.assigned_at ASC`,
    [jobId]
  );
  return rows;
}

async function isTechnicianOnJob(client, jobId, technicianId) {
  const { rows } = await client.query(
    `SELECT 1 FROM job_assignments WHERE job_id = $1 AND technician_id = $2 AND unassigned_at IS NULL`,
    [jobId, technicianId]
  );
  return rows.length > 0;
}

// Finds the technician's other active assignments (excluding archived jobs
// — see docs/decisions.md) and checks each one's window against `job`'s.
// Returns the first conflicting job found, or null.
async function findConflict(client, job, technicianId) {
  const { rows } = await client.query(
    `SELECT j.* FROM job_assignments ja
     JOIN jobs j ON j.id = ja.job_id
     WHERE ja.technician_id = $1 AND ja.unassigned_at IS NULL
       AND j.id != $2 AND j.archived = false`,
    [technicianId, job.id]
  );
  const thisWindow = jobWindow(job);
  for (const other of rows) {
    if (windowsOverlap(thisWindow, jobWindow(other))) return other;
  }
  return null;
}

// The one place a technician gets assigned to a job. Used by both
// POST /jobs/:id/assign and POST /jobs/bulk-assign.
// Throws ConflictError (safe to show to the user) on any rule violation.
async function assignTechnicianToJob(client, { jobId, technicianId, actorId }) {
  // FOR UPDATE serialises concurrent assign attempts on *this* job; it does
  // not fully close the race between two different jobs being assigned to
  // the same technician at the same instant. See docs/schema.md.
  const { rows: jobRows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
  const job = jobRows[0];
  if (!job) throw new ConflictError('Job not found.');
  if (job.archived) throw new ConflictError('This job is archived.');

  const { rows: techRows } = await client.query(
    `SELECT * FROM users WHERE id = $1 AND role = 'TECHNICIAN'`,
    [technicianId]
  );
  const technician = techRows[0];
  if (!technician) throw new ConflictError('Technician not found.');

  if (await isTechnicianOnJob(client, jobId, technicianId)) {
    throw new ConflictError(`${technician.name} is already assigned to this job.`);
  }

  const conflict = await findConflict(client, job, technicianId);
  if (conflict) {
    throw new ConflictError(
      `${technician.name} is already assigned to "${conflict.customer_name}" on ${conflict.scheduled_date} ` +
        `at ${conflict.start_time} (${conflict.estimated_duration} min), which overlaps this job's window.`
    );
  }

  await client.query(
    `INSERT INTO job_assignments (job_id, technician_id) VALUES ($1, $2)`,
    [jobId, technicianId]
  );

  if (job.status === 'UNASSIGNED') {
    await client.query(`UPDATE jobs SET status = 'ASSIGNED', updated_at = now() WHERE id = $1`, [jobId]);
  }

  await logEvent(client, {
    jobId,
    type: 'ASSIGNED',
    actorId,
    newValue: technician.name,
    detail: `Assigned ${technician.name} to this job.`,
  });

  return technician;
}

module.exports = {
  ConflictError,
  getJobOr404,
  activeAssignments,
  isTechnicianOnJob,
  findConflict,
  assignTechnicianToJob,
};
