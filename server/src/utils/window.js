// Everything to do with a job's scheduled window: turning (date, startTime,
// duration) into a comparable range, checking two windows for overlap, and
// deciding whether a job counts as "running late".
//
// scheduledDate is 'YYYY-MM-DD' and startTime is 'HH:MM' (24h) — both plain
// strings, on purpose (see docs/decisions.md). We only ever turn them into
// real Date objects right here, for the duration of one comparison.

function windowRange(scheduledDate, startTime, estimatedDuration) {
  const start = new Date(`${scheduledDate}T${startTime}:00`);
  const end = new Date(start.getTime() + estimatedDuration * 60000);
  return { start, end };
}

// Two half-open intervals [startA, endA) and [startB, endB) overlap iff
// startA < endB && startB < endA. A job that ends at 10:00 and one that
// starts at 10:00 do NOT overlap — back-to-back jobs are fine.
function windowsOverlap(a, b) {
  return a.start < b.end && b.start < a.end;
}

function jobWindow(job) {
  return windowRange(job.scheduled_date, job.start_time, job.estimated_duration);
}

function isLate(job, now = new Date()) {
  if (job.status === 'COMPLETED') return false;
  const { end } = jobWindow(job);
  return end < now;
}

// Identifies "this exact window" for alert-dismissal purposes. Changing the
// date, start time, or duration produces a different signature, which is
// exactly what lets a dismissed alert come back after a reschedule.
function windowSignature(job) {
  return `${job.scheduled_date}|${job.start_time}|${job.estimated_duration}`;
}

module.exports = { windowRange, windowsOverlap, jobWindow, isLate, windowSignature };
