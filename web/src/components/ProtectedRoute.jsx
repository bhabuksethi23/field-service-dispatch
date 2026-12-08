import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Client-side gating only -- a nicety so a technician never even sees a
// dispatcher-only nav link or page shell. The real enforcement is the
// server's requireRole middleware; this component enforces nothing on its
// own that the API doesn't already enforce.
export default function ProtectedRoute({ roles, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'DISPATCHER' ? '/dashboard' : '/my-jobs'} replace />;
  }
  return children;
}
