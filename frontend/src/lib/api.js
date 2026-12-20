const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 4500);

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });

    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
      throw new Error(msg);
    }

    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export const api = {
  checkHealth: () => request('/actuator/health', { timeoutMs: 2500 }),
  getPrometheus: () => request('/actuator/prometheus', { timeoutMs: 2500, headers: { Accept: 'text/plain' } }),
  getSummary: () => request('/api/dashboard/summary'),
  listWorkflows: () => request('/api/workflows'),
  createWorkflow: (name) => request('/api/workflows', { method: 'POST', body: JSON.stringify({ name }) }),
  listJobs: (workflowId) => request(`/api/workflows/${workflowId}/jobs`),
  listDependencies: (workflowId) => request(`/api/workflows/${workflowId}/dependencies`),
  createJob: (job) => request('/api/jobs', { method: 'POST', body: JSON.stringify(job) }),
  deleteJob: (jobId) => request(`/api/jobs/${jobId}`, { method: 'DELETE' }),
  addDependency: (dep) => request('/api/dependencies', { method: 'POST', body: JSON.stringify(dep) }),
  deleteDependency: (depId) => request(`/api/dependencies/${depId}`, { method: 'DELETE' }),
  triggerWorkflow: (workflowId) => request(`/api/executions/trigger/${workflowId}`, { method: 'POST' }),
  listExecutions: () => request('/api/executions'),
  getExecutionStatus: (executionId) => request(`/api/executions/${executionId}/status`),
  listOutbox: () => request('/api/outbox'),
};
