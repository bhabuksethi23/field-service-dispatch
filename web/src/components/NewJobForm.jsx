import { useState } from 'react';
import { api } from '../api';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];

export default function NewJobForm({ onClose, onCreated }) {
  const [form, setForm] = useState({
    customerName: '',
    siteAddress: '',
    description: '',
    priority: 'MEDIUM',
    scheduledDate: new Date().toISOString().slice(0, 10),
    startTime: '09:00',
    estimatedDuration: 60,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.createJob({ ...form, estimatedDuration: Number(form.estimatedDuration) });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h2>New Job</h2>
        {error && <div className="alert-box">{error}</div>}
        <label>Customer name
          <input value={form.customerName} onChange={(e) => set('customerName', e.target.value)} required />
        </label>
        <label>Site address
          <input value={form.siteAddress} onChange={(e) => set('siteAddress', e.target.value)} required />
        </label>
        <label>Description of work
          <textarea value={form.description} onChange={(e) => set('description', e.target.value)} required />
        </label>
        <div className="form-row">
          <label>Priority
            <select value={form.priority} onChange={(e) => set('priority', e.target.value)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label>Scheduled date
            <input type="date" value={form.scheduledDate} onChange={(e) => set('scheduledDate', e.target.value)} required />
          </label>
        </div>
        <div className="form-row">
          <label>Start time
            <input type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} required />
          </label>
          <label>Duration (minutes)
            <input type="number" min="1" value={form.estimatedDuration} onChange={(e) => set('estimatedDuration', e.target.value)} required />
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create job'}</button>
        </div>
      </form>
    </div>
  );
}
