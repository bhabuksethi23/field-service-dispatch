// Single shared connection pool. Every route imports `query` from here
// instead of opening its own client — keeps connection handling in one place.
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Supabase's pooled connection string needs SSL; a plain localhost one
  // (our dev DB) doesn't support it at all, so only turn it on when the URL
  // isn't pointing at localhost.
  ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "")
    ? false
    : { rejectUnauthorized: false },
});
pool.on("error", (err) =>
  console.error("Database connection error:", err.message),
);
function query(text, params) {
  return pool.query(text, params);
}

// Run a few statements as one transaction. Used by bulk-assign, where each
// job's assignment must not be half-applied if something after it throws.
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
