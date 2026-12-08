import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge, PriorityBadge, LateBadge } from '../components/Badges';
import Timeline from '../components/Timeline';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];
const NEXT_ACTION = { ASSIGNED: 'EN_ROUTE', EN_ROUTE: 'ON_SITE', ON_SITE: 'COMPLETED' };
const NEXT_LABEL = { EN_ROUTE: 'Mark En Route', ON_SITE: 'Mark On Site', COMPLETED: 'Complete job' };

export default function JobDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [job, setJob] = useState(null);
  const [technicians, setTechnicians] = useState([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [assignTech, setAssignTech] = useState('');
  const [partForm, setPartForm] = useState({ partName: '', quantity: 1 });
  const [note, setNote] = useState('');
  const [completionNote, setCompletionNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.getJob(id).then(setJob).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (user?.role === 'DISPATCHER') api.technicians().then(setTechnicians).catch(() => {});
  }, [user]);

  if (error) return <div className="page"><div className="alert-box">{error}</div></div>;
  if (!job) return <div className="page">Loading…</div>;

  const isDispatcher = user.role === 'DISPATCHER';
  const isAssignedToMe = job.assignments.some((a) => a.technicianId === user.id);
  const canAct = isDispatcher || isAssignedToMe;
  const nextAction = NEXT_ACTION[job.status];
  const assignedIds = new Set(job.assignments.map((a) => a.technicianId));
  const availableTechs = technicians.filter((t) => !assignedIds.has(t.id));

  async function withBusy(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit() {
    setEditForm({
      customerName: job.customerName,
      siteAddress: job.siteAddress,
      description: job.description,
      priority: job.priority,
      scheduledDate: job.scheduledDate,
      startTime: job.startTime,
      estimatedDuration: job.estimatedDuration,
    });
    setEditing(true);
  }

  return (
    <div className="page">
      <button className="btn btn-ghost" onClick={() => navigate(-1)}>← Back</button>

      {error && <div className="alert-box">{error}</div>}

      <div className="job-detail-header">
        <div>
          <h1>{job.customerName} {job.isLate && <LateBadge />}</h1>
          <p className="muted">{job.siteAddress}</p>
        </div>
        <div className="job-detail-badges">
          <PriorityBadge priority={job.priority} />
          <StatusBadge status={job.status} />
          {job.archived && <span className="badge">ARCHIVED</span>}
        </div>
      </div>

      <div className="detail-grid">
        <div className="card">
          <div className="card-header-row">
            <h2>Details</h2>
            {isDispatcher && !editing && <button className="btn btn-ghost" onClick={startEdit}>Edit</button>}
          </div>

          {!editing ? (
            <dl className="detail-list">
              <dt>Description</dt><dd>{job.description}</dd>
              <dt>Scheduled</dt><dd>{job.scheduledDate} at {job.startTime} ({job.estimatedDuration} min)</dd>
              {job.completionNote && (<><dt>Completion note</dt><dd>{job.completionNote}</dd></>)}
            </dl>
          ) : (
            <form
              className="edit-form"
              onSubmit={(e) => {
                e.preventDefault();
                withBusy(async () => {
                  await api.updateJob(job.id, { ...editForm, estimatedDuration: Number(editForm.estimatedDuration) });
                  setEditing(false);
                });
              }}
            >
              <label>Customer name<input value={editForm.customerName} onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })} /></label>
              <label>Site address<input value={editForm.siteAddress} onChange={(e) => setEditForm({ ...editForm, siteAddress: e.target.value })} /></label>
              <label>Description<textarea value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></label>
              <div className="form-row">
                <label>Priority
                  <select value={editForm.priority} onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label>Date<input type="date" value={editForm.scheduledDate} onChange={(e) => setEditForm({ ...editForm, scheduledDate: e.target.value })} /></label>
              </div>
              <div className="form-row">
                <label>Start time<input type="time" value={editForm.startTime} onChange={(e) => setEditForm({ ...editForm, startTime: e.target.value })} /></label>
                <label>Duration (min)<input type="number" min="1" value={editForm.estimatedDuration} onChange={(e) => setEditForm({ ...editForm, estimatedDuration: e.target.value })} /></label>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
              </div>
            </form>
          )}

          {isDispatcher && (
            <div className="archive-row">
              {!job.archived ? (
                <button className="btn btn-ghost" onClick={() => withBusy(() => api.archiveJob(job.id))}>Archive job</button>
              ) : (
                <button className="btn btn-ghost" onClick={() => withBusy(() => api.restoreJob(job.id))}>Restore job</button>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Technicians</h2>
          {job.assignments.length === 0 && <p className="muted">No one assigned yet.</p>}
          <ul className="assignment-list">
            {job.assignments.map((a) => (
              <li key={a.technicianId}>
                <span>{a.technicianName}</span>
                {isDispatcher && (
                  <button className="btn btn-ghost btn-small" onClick={() => withBusy(() => api.unassignJob(job.id, a.technicianId))}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {isDispatcher && !job.archived && job.status !== 'COMPLETED' && (
            <div className="assign-form">
              <select value={assignTech} onChange={(e) => setAssignTech(e.target.value)}>
                <option value="">Assign a technician…</option>
                {availableTechs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <button
                className="btn btn-primary"
                disabled={!assignTech || busy}
                onClick={() => withBusy(async () => { await api.assignJob(job.id, Number(assignTech)); setAssignTech(''); })}
              >
                Assign
              </button>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Status</h2>
          <p>Current: <StatusBadge status={job.status} /></p>
          {canAct && nextAction && nextAction !== 'COMPLETED' && (
            <button className="btn btn-primary" disabled={busy} onClick={() => withBusy(() => api.advanceStatus(job.id, nextAction))}>
              {NEXT_LABEL[nextAction]}
            </button>
          )}
          {canAct && nextAction === 'COMPLETED' && (
            <div className="complete-form">
              <textarea
                placeholder="Completion note (required)…"
                value={completionNote}
                onChange={(e) => setCompletionNote(e.target.value)}
              />
              <button
                className="btn btn-primary"
                disabled={busy || !completionNote.trim() || job.partsUsed.length === 0}
                onClick={() => withBusy(async () => { await api.advanceStatus(job.id, 'COMPLETED', completionNote); setCompletionNote(''); })}
              >
                Complete job
              </button>
              {job.partsUsed.length === 0 && <p className="muted small">At least one part used is required before completing.</p>}
            </div>
          )}
          {!canAct && <p className="muted">Only the assigned technician or a dispatcher can advance this job.</p>}
          {!nextAction && job.status !== 'COMPLETED' && <p className="muted">Assign a technician first.</p>}
        </div>

        <div className="card">
          <h2>Parts used</h2>
          {job.partsUsed.length === 0 && <p className="muted">None recorded yet.</p>}
          <ul className="parts-list">
            {job.partsUsed.map((p) => (
              <li key={p.id}>{p.partName} × {p.quantity} <span className="muted">— {p.recordedBy}</span></li>
            ))}
          </ul>
          {canAct && job.status !== 'COMPLETED' && !job.archived && (
            <form
              className="part-form"
              onSubmit={(e) => {
                e.preventDefault();
                withBusy(async () => {
                  await api.addPart(job.id, partForm.partName, Number(partForm.quantity));
                  setPartForm({ partName: '', quantity: 1 });
                });
              }}
            >
              <input placeholder="Part name" value={partForm.partName} onChange={(e) => setPartForm({ ...partForm, partName: e.target.value })} required />
              <input type="number" min="1" value={partForm.quantity} onChange={(e) => setPartForm({ ...partForm, quantity: e.target.value })} required />
              <button className="btn btn-secondary" type="submit" disabled={busy}>Add</button>
            </form>
          )}
        </div>

        <div className="card wide">
          <h2>Timeline</h2>
          {canAct && (
            <form
              className="note-form"
              onSubmit={(e) => {
                e.preventDefault();
                withBusy(async () => { await api.addNote(job.id, note); setNote(''); });
              }}
            >
              <input placeholder="Add a note…" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-ghost" type="submit" disabled={busy || !note.trim()}>Add note</button>
            </form>
          )}
          <Timeline events={job.timeline} />
        </div>
      </div>
    </div>
  );
}
