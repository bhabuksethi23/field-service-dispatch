// Wipes and repopulates the database with enough demo data to show the
// system doing something real: a dispatcher, four technicians, ~24 jobs
// spread across yesterday/today/this week in every status, including a
// couple that are deliberately left running late and one dismissed alert.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || '') ? false : { rejectUnauthorized: false },
});

function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

async function main() {
  console.log('Clearing existing data...');
  await pool.query(
    'TRUNCATE alert_dismissals, job_events, parts_used, job_assignments, jobs, users RESTART IDENTITY CASCADE'
  );

  console.log('Creating users...');
  const passwordHash = await bcrypt.hash('password123', 10);
  const people = [
    ['Priya Dispatcher', 'dispatcher@fielddispatch.test', 'DISPATCHER'],
    ['Arjun Mehta', 'arjun@fielddispatch.test', 'TECHNICIAN'],
    ['Simran Kaur', 'simran@fielddispatch.test', 'TECHNICIAN'],
    ['Rohit Sharma', 'rohit@fielddispatch.test', 'TECHNICIAN'],
    ['Fatima Khan', 'fatima@fielddispatch.test', 'TECHNICIAN'],
  ];
  const userIds = {};
  for (const [name, email, role] of people) {
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id`,
      [name, email, passwordHash, role]
    );
    userIds[email] = rows[0].id;
  }
  const dispatcherId = userIds['dispatcher@fielddispatch.test'];
  const techIds = [
    userIds['arjun@fielddispatch.test'],
    userIds['simran@fielddispatch.test'],
    userIds['rohit@fielddispatch.test'],
    userIds['fatima@fielddispatch.test'],
  ];
  const techNames = ['Arjun Mehta', 'Simran Kaur', 'Rohit Sharma', 'Fatima Khan'];

  console.log('Creating jobs...');
  const customers = [
    ['Meera Gupta', '14 Lajpat Nagar, Delhi', 'AC not cooling, suspected gas leak'],
    ['Raj Traders', 'Shop 6, Karol Bagh Market, Delhi', 'Shop HVAC unit servicing'],
    ['Sunil Verma', 'B-22 Model Town, Delhi', 'Kitchen sink pipe leak'],
    ['Anita Residency', 'Flat 301, Vasant Kunj, Delhi', 'Geyser installation'],
    ['Kapoor Household', '9 Greater Kailash, Delhi', 'Washing machine not draining'],
    ['Delhi Bakers Co.', 'Industrial Area Phase 2, Delhi', 'Walk-in fridge compressor noise'],
    ['Nisha Agarwal', '77 Dwarka Sector 12, Delhi', 'Bathroom fitting replacement'],
    ['Metro Textiles', 'Okhla Phase 1, Delhi', 'Central AC annual maintenance'],
    ['Vikram Singh', '45 Rohini Sector 9, Delhi', 'Microwave repair'],
    ['Green Leaf Cafe', 'Connaught Place, Delhi', 'Dishwasher not heating water'],
    ['Priyanka Joshi', '12 Saket, Delhi', 'Ceiling fan wiring issue'],
    ['Sharma Clinic', 'Lajpat Nagar 2, Delhi', 'Split AC installation x2'],
  ];
  const priorities = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];
  const startTimes = ['09:00', '10:30', '11:00', '13:00', '14:30', '16:00'];

  const jobs = [];
  // Yesterday: a mix, including two left incomplete so they read as "running late".
  jobs.push({ c: customers[0], day: dateOffset(-1), time: '09:00', dur: 90, priority: 'HIGH', finish: true });
  jobs.push({ c: customers[1], day: dateOffset(-1), time: '11:00', dur: 120, priority: 'MEDIUM', finish: true });
  jobs.push({ c: customers[2], day: dateOffset(-1), time: '14:00', dur: 60, priority: 'EMERGENCY', finish: false, advance: 'EN_ROUTE' }); // late
  jobs.push({ c: customers[3], day: dateOffset(-1), time: '16:00', dur: 90, priority: 'LOW', finish: false, advance: 'ON_SITE' }); // late, will be dismissed then

  // Today: full spread of statuses.
  jobs.push({ c: customers[4], day: dateOffset(0), time: '09:00', dur: 60, priority: 'MEDIUM', finish: true });
  jobs.push({ c: customers[5], day: dateOffset(0), time: '10:30', dur: 90, priority: 'HIGH', advance: 'ON_SITE' });
  jobs.push({ c: customers[6], day: dateOffset(0), time: '13:00', dur: 45, priority: 'LOW', advance: 'EN_ROUTE' });
  jobs.push({ c: customers[7], day: dateOffset(0), time: '14:30', dur: 120, priority: 'MEDIUM', advance: 'ASSIGNED' });
  jobs.push({ c: customers[8], day: dateOffset(0), time: '16:00', dur: 30, priority: 'LOW' }); // unassigned

  // Tomorrow / this week: mostly unassigned + a couple pre-assigned, for bulk-assign and conflict demos.
  jobs.push({ c: customers[9], day: dateOffset(1), time: '09:00', dur: 60, priority: 'MEDIUM' });
  jobs.push({ c: customers[10], day: dateOffset(1), time: '09:30', dur: 60, priority: 'HIGH' }); // overlaps the one above if assigned to same tech
  jobs.push({ c: customers[11], day: dateOffset(1), time: '13:00', dur: 150, priority: 'EMERGENCY', advance: 'ASSIGNED' });
  jobs.push({ c: customers[0], day: dateOffset(2), time: '10:00', dur: 60, priority: 'LOW' });
  jobs.push({ c: customers[1], day: dateOffset(2), time: '11:30', dur: 90, priority: 'MEDIUM' });
  jobs.push({ c: customers[2], day: dateOffset(2), time: '15:00', dur: 60, priority: 'LOW' });
  jobs.push({ c: customers[3], day: dateOffset(3), time: '09:00', dur: 60, priority: 'HIGH' });
  jobs.push({ c: customers[4], day: dateOffset(3), time: '10:30', dur: 60, priority: 'MEDIUM' });
  jobs.push({ c: customers[5], day: dateOffset(4), time: '09:00', dur: 90, priority: 'LOW' });
  jobs.push({ c: customers[6], day: dateOffset(-2), time: '09:00', dur: 60, priority: 'MEDIUM', finish: true });
  jobs.push({ c: customers[7], day: dateOffset(-2), time: '13:00', dur: 60, priority: 'LOW', finish: true });
  jobs.push({ c: customers[8], day: dateOffset(-3), time: '09:00', dur: 60, priority: 'MEDIUM', finish: true, archive: true });

  const parts = ['Compressor relay', 'Refrigerant gas (R32)', 'PVC pipe fitting', 'Drain pump', 'Capacitor', 'Thermostat', 'Copper wire (5m)', 'Washer'];

  let techCursor = 0;
  for (const spec of jobs) {
    const [customerName, siteAddress, description] = spec.c;
    const { rows } = await pool.query(
      `INSERT INTO jobs (customer_name, site_address, description, priority, scheduled_date, start_time, estimated_duration)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [customerName, siteAddress, description, spec.priority, spec.day, spec.time, spec.dur]
    );
    const jobId = rows[0].id;
    await pool.query(
      `INSERT INTO job_events (job_id, type, actor_id, detail) VALUES ($1,'CREATED',$2,$3)`,
      [jobId, dispatcherId, `Job created for ${customerName}.`]
    );

    const needsTech = spec.advance || spec.finish || spec.archive;
    let techId = null;
    if (needsTech || Math.random() > 0.4) {
      techId = techIds[techCursor % techIds.length];
      techCursor++;
      await pool.query(`INSERT INTO job_assignments (job_id, technician_id) VALUES ($1,$2)`, [jobId, techId]);
      await pool.query(`UPDATE jobs SET status = 'ASSIGNED' WHERE id = $1`, [jobId]);
      await pool.query(
        `INSERT INTO job_events (job_id, type, actor_id, new_value, detail) VALUES ($1,'ASSIGNED',$2,$3,$4)`,
        [jobId, dispatcherId, techNames[techIds.indexOf(techId)], `Assigned ${techNames[techIds.indexOf(techId)]} to this job.`]
      );
    }

    const steps = { ASSIGNED: [], EN_ROUTE: ['EN_ROUTE'], ON_SITE: ['EN_ROUTE', 'ON_SITE'] };
    if (spec.advance && steps[spec.advance]) {
      let prev = 'ASSIGNED';
      for (const s of steps[spec.advance]) {
        await pool.query(`UPDATE jobs SET status = $1 WHERE id = $2`, [s, jobId]);
        await pool.query(
          `INSERT INTO job_events (job_id, type, actor_id, old_value, new_value) VALUES ($1,'STATUS_CHANGE',$2,$3,$4)`,
          [jobId, techId, prev, s]
        );
        prev = s;
      }
    }

    if (spec.finish) {
      let prev = 'ASSIGNED';
      for (const s of ['EN_ROUTE', 'ON_SITE']) {
        await pool.query(
          `INSERT INTO job_events (job_id, type, actor_id, old_value, new_value) VALUES ($1,'STATUS_CHANGE',$2,$3,$4)`,
          [jobId, techId, prev, s]
        );
        prev = s;
      }
      const part = parts[Math.floor(Math.random() * parts.length)];
      await pool.query(
        `INSERT INTO parts_used (job_id, part_name, quantity, recorded_by_id) VALUES ($1,$2,$3,$4)`,
        [jobId, part, 1 + Math.floor(Math.random() * 2), techId]
      );
      await pool.query(
        `INSERT INTO job_events (job_id, type, actor_id, new_value) VALUES ($1,'PART_USED',$2,$3)`,
        [jobId, techId, `${part} x1`]
      );
      const note = 'Completed as requested. Customer confirmed everything is working.';
      await pool.query(
        `UPDATE jobs SET status = 'COMPLETED', completion_note = $1, completed_at = (scheduled_date::date + start_time::time + (estimated_duration || ' minutes')::interval + interval '20 minutes') WHERE id = $2`,
        [note, jobId]
      );
      await pool.query(
        `INSERT INTO job_events (job_id, type, actor_id, old_value, new_value, detail) VALUES ($1,'STATUS_CHANGE',$2,'ON_SITE','COMPLETED',$3)`,
        [jobId, techId, `Completed: ${note}`]
      );
    }

    if (spec.archive) {
      await pool.query(`UPDATE jobs SET archived = true WHERE id = $1`, [jobId]);
      await pool.query(`INSERT INTO job_events (job_id, type, actor_id) VALUES ($1,'ARCHIVED',$2)`, [jobId, dispatcherId]);
    }
  }

  // Dismiss the alert on the 4th seeded job (yesterday 16:00, left On Site) so
  // the demo shows one active late alert and one already-dismissed one.
  const dismissTarget = await pool.query(
    `SELECT id, scheduled_date, start_time, estimated_duration FROM jobs WHERE customer_name = $1 AND scheduled_date = $2`,
    [customers[3][0], dateOffset(-1)]
  );
  if (dismissTarget.rows[0]) {
    const j = dismissTarget.rows[0];
    await pool.query(
      `INSERT INTO alert_dismissals (job_id, dismissed_by_id, window_signature) VALUES ($1,$2,$3)`,
      [j.id, dispatcherId, `${j.scheduled_date}|${j.start_time}|${j.estimated_duration}`]
    );
  }

  console.log('Seed complete.');
  console.log('Demo credentials (all passwords: password123):');
  people.forEach(([name, email, role]) => console.log(`  ${role.padEnd(10)} ${email}  (${name})`));
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
