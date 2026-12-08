import { NavLink, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../api';

export default function NavBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    if (user?.role !== 'DISPATCHER') return;
    let cancelled = false;
    const load = () => api.alerts().then((rows) => !cancelled && setAlertCount(rows.length)).catch(() => {});
    load();
    const id = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [user]);

  if (!user) return null;

  return (
    <nav className="navbar">
      <div className="navbar-brand">Field Service Dispatch</div>
      <div className="navbar-links">
        {user.role === 'DISPATCHER' ? (
          <>
            <NavLink to="/dashboard">Dashboard</NavLink>
            <NavLink to="/jobs">Jobs</NavLink>
            <NavLink to="/alerts">
              Alerts{alertCount > 0 && <span className="nav-badge">{alertCount}</span>}
            </NavLink>
            <NavLink to="/technicians">Technicians</NavLink>
          </>
        ) : (
          <NavLink to="/my-jobs">My Jobs</NavLink>
        )}
      </div>
      <div className="navbar-user">
        <span>{user.name} · {user.role === 'DISPATCHER' ? 'Dispatcher' : 'Technician'}</span>
        <button
          className="btn btn-ghost"
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          Log out
        </button>
      </div>
    </nav>
  );
}
