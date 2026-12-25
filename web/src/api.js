// One tiny wrapper around fetch instead of pulling in axios — this app
// makes maybe fifteen distinct calls, all JSON in/out except the CSV
// export, so a dependency didn't earn its keep.
const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:4000/api";

function getToken() {
  return localStorage.getItem("dispatch_token");
}

async function request(path, { method = "GET", body, raw = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (raw) {
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res;
  }

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    const message = (isJson && data?.error) || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}
export async function wakeServer() {
  for (let i = 0; i < 15; i++) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("Server is not responding. Please try again in a minute.");
}
export const api = {
  login: (email, password) =>
    request("/auth/login", { method: "POST", body: { email, password } }),
  me: () => request("/auth/me"),

  listJobs: (params) =>
    request(`/jobs?${new URLSearchParams(params).toString()}`),
  getJob: (id) => request(`/jobs/${id}`),
  createJob: (body) => request("/jobs", { method: "POST", body }),
  updateJob: (id, body) => request(`/jobs/${id}`, { method: "PUT", body }),
  archiveJob: (id) => request(`/jobs/${id}/archive`, { method: "POST" }),
  restoreJob: (id) => request(`/jobs/${id}/restore`, { method: "POST" }),
  assignJob: (id, technicianId) =>
    request(`/jobs/${id}/assign`, { method: "POST", body: { technicianId } }),
  unassignJob: (id, technicianId) =>
    request(`/jobs/${id}/unassign`, { method: "POST", body: { technicianId } }),
  advanceStatus: (id, action, completionNote) =>
    request(`/jobs/${id}/status`, {
      method: "POST",
      body: { action, completionNote },
    }),
  addPart: (id, partName, quantity) =>
    request(`/jobs/${id}/parts`, {
      method: "POST",
      body: { partName, quantity },
    }),
  addNote: (id, text) =>
    request(`/jobs/${id}/notes`, { method: "POST", body: { text } }),
  bulkAssign: (jobIds, technicianId) =>
    request("/jobs/bulk-assign", {
      method: "POST",
      body: { jobIds, technicianId },
    }),

  async exportCsv(date) {
    const res = await request(`/jobs/export?date=${date}`, { raw: true });
    return res.blob();
  },

  dashboard: () => request("/dashboard"),
  alerts: () => request("/alerts"),
  dismissAlert: (jobId) =>
    request(`/alerts/${jobId}/dismiss`, { method: "POST" }),

  technicians: () => request("/users/technicians"),
  createTechnician: (body) => request("/users", { method: "POST", body }),
};

export { getToken, BASE_URL };
