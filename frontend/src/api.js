const API_BASE = import.meta.env.VITE_API_URL || '';

function getToken() {
  return localStorage.getItem('na_token');
}

export async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      body: options.body != null ? JSON.stringify(options.body) : undefined
    });
  } catch {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const err = new Error(offline
      ? 'Este dispositivo parece estar sin conexión. Revisa internet o la red de la empresa.'
      : 'La página abrió, pero no respondió la API. Puede estar reiniciándose o existir un problema de red; revisa Estado del servicio en Configuración.');
    err.status = 0;
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const AuthApi = {
  login: (username, password) => api('/api/auth/login', { method: 'POST', body: { username, password } }),
  me: () => api('/api/auth/me')
};
