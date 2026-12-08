const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Dispatcher-only: the list of technicians, for assignment dropdowns.
router.get('/technicians', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const { rows } = await query(
    `SELECT id, name, email FROM users WHERE role = 'TECHNICIAN' ORDER BY name ASC`
  );
  res.json(rows);
});

// Dispatcher-only: add a technician account. There's no self-service sign-up
// (see docs/architecture.md) — this is the one way a new account gets made
// after the seed script.
router.post('/', requireAuth, requireRole('DISPATCHER'), async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email and password are required.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existing = await query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
  if (existing.rows.length) {
    return res.status(409).json({ error: 'An account with that email already exists.' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const { rows } = await query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'TECHNICIAN')
     RETURNING id, name, email, role`,
    [name.trim(), normalizedEmail, passwordHash]
  );
  res.status(201).json(rows[0]);
});

module.exports = router;
