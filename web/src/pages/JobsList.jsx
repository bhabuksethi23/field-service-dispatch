import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { StatusBadge, PriorityBadge, LateBadge } from '../components/Badges';
import NewJobForm from '../components/NewJobForm';

const STATUSES = ['UNASSIGNED', 'ASSIGNED', 'EN_ROUTE', 'ON_SITE', 'COMPLETED'];
const PAGE_SIZE = 15;

export default function JobsList() {
  const [filters, setFilters] = useState({ q: '', status: '', technicianId: '', date: '', sort: 'scheduledDate', dir: 'asc' });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ data: [], total: 0 });
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [bulkTech, setBulkTech] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [showNewJob, setShowNewJob] = useState(false);
  const [exportDate, setExportDate] = useState(new Date().toISOString().slice(0, 10));

  const load = useCallback(() => {
    setLoading(true);
    const params = { ...filters, page, pageSize: PAGE_SIZE };
    Object.keys(params).forEach((k) => params[k] === '' && delete params[k]);
    api
      .listJobs(params)
      .then((r) => {
        setResult(r);
        setError('');
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [filters, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.technicians().then(setTechnicians).catch(() => {}); }, []);

  function updateFilter(key, value) {
    setPage(1);
    setSelected(new Set());
    setFilters((f) => ({ ...f, [key]: value }));
  }

  function clearFilters() {
    setPage(1);
    setSelected(new Set());
    setFilters({ q: '', status: '', technicianId: '', date: '', sort: 'scheduledDate', dir: 'asc' });
  }

  function toggleSort(col) {
    setFilters((f) => ({ ...f, sort: col, dir: f.sort === col && f.dir === 'asc' ? 'desc' : 'asc' }));
  }

  function toggleSelect(job) {
    if (job.status !== 'UNASSIGNED') return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(job.id)) next.delete(job.id);
      else next.add(job.id);
      return next;
    });
  }

  const selectedJobs = result.data.filter((j) => selected.has(j.id));
  const selectedDates = new Set(selectedJobs.map((j) => j.scheduledDate));

  async function runBulkAssign() {
    if (!bulkTech || selected.size === 0) return;
    setBulkBusy(true);
    setBulkResult(null);
    try {
      const res = await api.bulkAssign([...selected], Number(bulkTech));
      setBulkResult(res);
      setSelected(new Set());
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBulkBusy(false);
    }
  }

  async function downloadCsv() {
    try {
      const blob = await api.exportCsv(exportDate);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dispatch-sheet-${exportDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  }

  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  return (
    <div className="page">
      <div className="page-header">
        <h1>Dispatch Queue</h1>
        <button className="btn btn-primary" onClick={() => setShowNewJob(true)}>+ New Job</button>
      </div>

      {error && <div className="alert-box">{error}</div>}

      {showNewJob && (
        <NewJobForm
          onClose={() => setShowNewJob(false)}
          onCreated={() => { setShowNewJob(false); load(); }}
        />
      )}

      <div className="toolbar">
        <input
          placeholder="Search customer or address…"
          value={filters.q}
          onChange={(e) => updateFilter('q', e.target.value)}
        />
        <select value={filters.status} onChange={(e) => updateFilter('status', e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <select value={filters.technicianId} onChange={(e) => updateFilter('technicianId', e.target.value)}>
          <option value="">All technicians</option>
          {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input type="date" value={filters.date} onChange={(e) => updateFilter('date', e.target.value)} />
        {(filters.q || filters.status || filters.technicianId || filters.date) && (
          <button className="btn btn-ghost" onClick={clearFilters}>Clear filters</button>
        )}

        <div className="toolbar-spacer" />
        <input type="date" value={exportDate} onChange={(e) => setExportDate(e.target.value)} />
        <button className="btn btn-secondary" onClick={downloadCsv}>Export day as CSV</button>
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar">
          <span>{selected.size} job(s) selected{selectedDates.size > 1 ? ' (multiple dates — server will reject mismatched ones)' : ''}</span>
          <select value={bulkTech} onChange={(e) => setBulkTech(e.target.value)}>
            <option value="">Assign to…</option>
            {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button className="btn btn-primary" onClick={runBulkAssign} disabled={!bulkTech || bulkBusy}>
            {bulkBusy ? 'Assigning…' : 'Bulk assign'}
          </button>
          <button className="btn btn-ghost" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      {bulkResult && (
        <div className="card bulk-result">
          <strong>Bulk assign result:</strong> {bulkResult.succeeded} succeeded, {bulkResult.failed} failed.
          <ul>
            {bulkResult.results.filter((r) => !r.success).map((r) => (
              <li key={r.jobId} className="muted">Job #{r.jobId}: {r.message}</li>
            ))}
          </ul>
        </div>
      )}

      <table className="job-table">
        <thead>
          <tr>
            <th></th>
            <th className="sortable" onClick={() => toggleSort('scheduledDate')}>Date / Time</th>
            <th>Customer</th>
            <th>Site Address</th>
            <th className="sortable" onClick={() => toggleSort('priority')}>Priority</th>
            <th className="sortable" onClick={() => toggleSort('status')}>Status</th>
            <th>Technician(s)</th>
          </tr>
        </thead>
        <tbody>
          {loading && <tr><td colSpan={7}>Loading…</td></tr>}
          {!loading && result.data.length === 0 && <tr><td colSpan={7}>No jobs match these filters.</td></tr>}
          {result.data.map((job) => (
            <tr key={job.id} className={job.isLate ? 'row-late' : ''}>
              <td>
                {job.status === 'UNASSIGNED' && (
                  <input type="checkbox" checked={selected.has(job.id)} onChange={() => toggleSelect(job)} />
                )}
              </td>
              <td>{job.scheduledDate} {job.startTime}</td>
              <td><Link to={`/jobs/${job.id}`}>{job.customerName}</Link> {job.isLate && <LateBadge />}</td>
              <td className="muted">{job.siteAddress}</td>
              <td><PriorityBadge priority={job.priority} /></td>
              <td><StatusBadge status={job.status} /></td>
              <td className="muted">{job.technicianNames || '—'}</td>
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
