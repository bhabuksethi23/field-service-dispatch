import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { StatusBadge, PriorityBadge, LateBadge } from '../components/Badges';

const STATUSES = ['UNASSIGNED', 'ASSIGNED', 'EN_ROUTE', 'ON_SITE', 'COMPLETED'];
const PAGE_SIZE = 15;

// Technicians get the same list endpoint as the dispatcher queue, but the
// server forces technicianId to the caller's own id no matter what's sent
// here -- so this page can't accidentally (or deliberately) ask for anyone
// else's jobs. See routes/jobsQuery.js.
export default function MyJobs() {
  const [filters, setFilters] = useState({ q: '', status: '', date: '' });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ data: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    const params = { ...filters, page, pageSize: PAGE_SIZE, archived: 'all' };
    Object.keys(params).forEach((k) => params[k] === '' && delete params[k]);
    api.listJobs(params).then(setResult).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [filters, page]);

  useEffect(() => { load(); }, [load]);

  function updateFilter(key, value) {
    setPage(1);
    setFilters((f) => ({ ...f, [key]: value }));
  }

  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  return (
    <div className="page">
      <h1>My Jobs</h1>
      {error && <div className="alert-box">{error}</div>}

      <div className="toolbar">
        <input placeholder="Search customer or address…" value={filters.q} onChange={(e) => updateFilter('q', e.target.value)} />
        <select value={filters.status} onChange={(e) => updateFilter('status', e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <input type="date" value={filters.date} onChange={(e) => updateFilter('date', e.target.value)} />
      </div>

      <table className="job-table">
        <thead>
          <tr><th>Date / Time</th><th>Customer</th><th>Site Address</th><th>Priority</th><th>Status</th></tr>
        </thead>
        <tbody>
          {loading && <tr><td colSpan={5}>Loading…</td></tr>}
          {!loading && result.data.length === 0 && <tr><td colSpan={5}>No jobs assigned to you match these filters.</td></tr>}
          {result.data.map((job) => (
            <tr key={job.id} className={job.isLate ? 'row-late' : ''}>
              <td>{job.scheduledDate} {job.startTime}</td>
              <td><Link to={`/jobs/${job.id}`}>{job.customerName}</Link> {job.isLate && <LateBadge />}</td>
              <td className="muted">{job.siteAddress}</td>
              <td><PriorityBadge priority={job.priority} /></td>
              <td><StatusBadge status={job.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="pagination">
        <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Prev</button>
        <span>Page {page} of {totalPages} ({result.total} jobs)</span>
        <button className="btn btn-ghost" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next →</button>
      </div>
    </div>
  );
}
