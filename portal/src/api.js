const API_BASE = import.meta.env.VITE_API_URL || '';

function getToken() {
  return localStorage.getItem('na_portal_token');
}

export async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    body: options.body != null ? JSON.stringify(options.body) : undefined
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const PortalApi = {
  login: (identifier, password) =>
    api('/api/portal/auth/login', { method: 'POST', body: { identifier, password } }),
  changePassword: (body) =>
    api('/api/portal/auth/change-password', { method: 'POST', body }),
  me: () => api('/api/portal/auth/me'),
  updateProfile: (body) =>
    api('/api/portal/profile', { method: 'PATCH', body }),
  dashboard: () => api('/api/portal/dashboard'),
  movements: () => api('/api/portal/movements'),
  claims: () => api('/api/portal/claims'),
  createClaim: (body) => api('/api/portal/claims', { method: 'POST', body })
};
