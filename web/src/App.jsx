import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import NavBar from './components/NavBar';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import JobsList from './pages/JobsList';
import JobDetail from './pages/JobDetail';
import MyJobs from './pages/MyJobs';
import Alerts from './pages/Alerts';
import Technicians from './pages/Technicians';

function Home() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'DISPATCHER' ? '/dashboard' : '/my-jobs'} replace />;
}

function Layout({ children }) {
  return (
    <>
      <NavBar />
      {children}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Home />} />

          <Route path="/dashboard" element={
            <ProtectedRoute roles={['DISPATCHER']}><Layout><Dashboard /></Layout></ProtectedRoute>
          } />
          <Route path="/jobs" element={
            <ProtectedRoute roles={['DISPATCHER']}><Layout><JobsList /></Layout></ProtectedRoute>
          } />
          <Route path="/alerts" element={
            <ProtectedRoute roles={['DISPATCHER']}><Layout><Alerts /></Layout></ProtectedRoute>
          } />
          <Route path="/technicians" element={
            <ProtectedRoute roles={['DISPATCHER']}><Layout><Technicians /></Layout></ProtectedRoute>
          } />

          {/* Job detail is shared: the page itself adapts to role, and the
              server is what actually enforces who can do what. */}
          <Route path="/jobs/:id" element={
            <ProtectedRoute><Layout><JobDetail /></Layout></ProtectedRoute>
          } />

          <Route path="/my-jobs" element={
            <ProtectedRoute roles={['TECHNICIAN']}><Layout><MyJobs /></Layout></ProtectedRoute>
          } />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
