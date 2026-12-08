import { useEffect, useState } from 'react';
import { api } from '../api';
import BarChart from '../components/BarChart';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.dashboard().then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="page"><div className="alert-box">{error}</div></div>;
  if (!data) return <div className="page">Loading…</div>;

  const { headline, byStatus, byTechnician, completedLast14Days } = data;

  return (
    <div className="page">
      <h1>Dashboard</h1>

      <div className="headline-grid">
        <div className="headline-card">
          <div className="headline-number">{headline.scheduledToday}</div>
          <div className="headline-label">Scheduled today</div>
        </div>
        <div className="headline-card">
          <div className="headline-number">{headline.completedToday}</div>
          <div className="headline-label">Completed today</div>
        </div>
        <div className="headline-card headline-warn">
          <div className="headline-number">{headline.runningLate}</div>
          <div className="headline-label">Running late</div>
        </div>
        <div className="headline-card">
          <div className="headline-number">{headline.unassigned}</div>
          <div className="headline-label">Unassigned</div>
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="card">
          <h2>Jobs by status</h2>
          <ul className="breakdown-list">
            {byStatus.map((s) => (
              <li key={s.status}>
                <span>{s.status.replace('_', ' ')}</span>
                <strong>{s.n}</strong>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2>Jobs by technician</h2>
          <p className="muted small">Open (non-completed) jobs currently assigned.</p>
          <ul className="breakdown-list">
            {byTechnician.map((t) => (
              <li key={t.technician}>
                <span>{t.technician}</span>
                <strong>{t.n}</strong>
              </li>
            ))}
          </ul>
        </div>
        <div className="card wide">
          <h2>Completed per day — last 14 days</h2>
          <BarChart data={completedLast14Days} xKey="date" yKey="completed" />
        </div>
      </div>
    </div>
  );
}
