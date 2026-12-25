import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { wakeServer } from "../api";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    wakeServer().catch(() => {});
  }, []);
  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await wakeServer();
      const user = await login(email, password);
      navigate(user.role === "DISPATCHER" ? "/dashboard" : "/my-jobs");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="centered-page">
      <form className="card login-card" onSubmit={handleSubmit}>
        <h1>Field Service Dispatch</h1>
        <p className="muted">Sign in to continue.</p>
        {error && <div className="alert-box">{error}</div>}
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <button className="btn btn-primary" type="submit" disabled={loading}>
          {loading ? "Signing in… (first load can take a minute)" : "Sign in"}
        </button>
        <div className="demo-creds">
          <strong>Demo accounts</strong> (password: <code>password123</code>)
          <div>dispatcher@fielddispatch.test</div>
          <div>arjun@fielddispatch.test (technician)</div>
        </div>
      </form>
    </div>
  );
}
