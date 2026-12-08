import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { StatusBadge } from '../components/Badges';

export default function Alerts() {
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState('');

  function load() {
    api.alerts().then(setAlerts).catch((e) => setError(e.message));
  }
  useEffect(load, []);

  async function dismiss(jobId) {
    try {
      await api.dismissAlert(jobId);
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="page">
      <h1>Running-Late Alerts</h1>
      <p className="muted">
        A job counts as late once its scheduled window has passed and it's still short of Completed.
        Dismissing one here only clears it for this scheduled window — if the job is rescheduled and
        goes late again, it comes back.
      </p>
      {error && <div className="alert-box">{error}</div>}
      {!alerts && <p>Loading…</p>}
      {alerts && alerts.length === 0 && <p className="muted">No running-late jobs right now.</p>}
      {alerts && alerts.length > 0 && (
        <ul className="alert-list">
          {alerts.map((a) => (
            <li key={a.id} className="card alert-item">
              <div>
                <Link to={`/jobs/${a.id}`}><strong>{a.customerName}</strong></Link>{' '}
                <span className="muted">— {a.scheduledDate} at {a.startTime} ({a.estimatedDuration} min)</span>
                <div><StatusBadge status={a.status} /></div>
              </div>
              <button className="btn btn-ghost" onClick={() => dismiss(a.id)}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
