import { useEffect, useState } from 'react';
import { api } from '../api';

// There's no self-service sign-up in this app (see docs/architecture.md) --
// a dispatcher creates every technician account from here.
export default function Technicians() {
  const [technicians, setTechnicians] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function load() {
    api.technicians().then(setTechnicians).catch((e) => setError(e.message));
  }
  useEffect(load, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.createTechnician(form);
      setForm({ name: '', email: '', password: '' });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <h1>Technicians</h1>
      {error && <div className="alert-box">{error}</div>}

      <div className="detail-grid">
        <div className="card">
          <h2>Current technicians</h2>
          <ul className="assignment-list">
            {technicians.map((t) => <li key={t.id}><span>{t.name}</span><span className="muted">{t.email}</span></li>)}
          </ul>
        </div>
        <div className="card">
          <h2>Add a technician</h2>
          <form className="edit-form" onSubmit={handleSubmit}>
            <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
            <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <label>Temporary password<input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={6} /></label>
            <button className="btn btn-primary" type="submit" disabled={busy}>Create account</button>
          </form>
        </div>
      </div>
    </div>
  );
}
