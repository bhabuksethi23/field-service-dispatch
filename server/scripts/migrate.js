// Applies db/schema.sql to whatever DATABASE_URL points at. Safe to run
// repeatedly — every statement in schema.sql is CREATE ... IF NOT EXISTS.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || '')
      ? false
      : { rejectUnauthorized: false },
  });
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  console.log('Applying db/schema.sql to', process.env.DATABASE_URL?.replace(/:[^:@]*@/, ':****@'));
  await pool.query(sql);
  console.log('Done.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
