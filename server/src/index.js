require('dotenv').config();
const express = require('express');
require('express-async-errors');
const cors = require('cors');
const { query } = require('./db');

app.get('/api/health/db', async (req, res) => {
  await query('SELECT 1');
  res.json({ ok: true });
});

const authRoutes = require('./routes/auth');
const jobRoutes = require('./routes/jobs');
const jobQueryRoutes = require('./routes/jobsQuery');
const userRoutes = require('./routes/users');
const dashboardRoutes = require('./routes/dashboard');
const alertRoutes = require('./routes/alerts');

const app = express();

app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
// jobQueryRoutes first: its literal paths (/, /export, /bulk-assign) must be
// matched before jobRoutes' /:id would otherwise treat "export" as an id.
app.use('/api/jobs', jobQueryRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api/users', userRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/alerts', alertRoutes);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`dispatch-server listening on :${port}`));
