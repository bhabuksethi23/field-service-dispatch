// Every mutation that touches a job writes one row here, in the same
// transaction/connection as the mutation itself. This is the only function
// in the codebase that inserts into job_events — so "every status change,
// assignment and note is in the timeline" is true by construction, not by
// every route author remembering to call something.
async function logEvent(client, { jobId, type, actorId = null, oldValue = null, newValue = null, detail = null }) {
  await client.query(
    `INSERT INTO job_events (job_id, type, actor_id, old_value, new_value, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [jobId, type, actorId, oldValue, newValue, detail]
  );
}

module.exports = { logEvent };
