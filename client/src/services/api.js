export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function apiUrl(path) {
  return path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
}

let accessToken = null;
let refreshPromise = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export class ApiError extends Error {
  constructor(message, status, code, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function performRefresh() {
  if (!refreshPromise) {
    refreshPromise = fetch(apiUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) {
          setAccessToken(null);
          return null;
        }
        const json = await res.json();
        const token = json?.data?.accessToken || null;
        setAccessToken(token);
        return token;
      })
      .catch(() => {
        setAccessToken(null);
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch(path, { method = 'GET', body, headers = {}, retry = true } = {}) {
  const reqHeaders = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  if (accessToken) {
    reqHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(apiUrl(path), {
    method,
    headers: reqHeaders,
    credentials: 'include',
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });

  // Attempt silent refresh once on expired access token
  if (res.status === 401 && retry && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/refresh')) {
    const newToken = await performRefresh();
    if (newToken) {
      return apiFetch(path, { method, body, headers, retry: false });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!res.ok) {
      throw new ApiError('Failed to export CSV', res.status, 'EXPORT_FAILED');
    }
    return res.text();
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    let message = json.message || 'Request failed';
    if (message === 'Validation failed' && json.details && typeof json.details === 'object') {
      const msgs = [];
      for (const targetErrors of Object.values(json.details)) {
        if (targetErrors && typeof targetErrors === 'object') {
          for (const fieldMsgs of Object.values(targetErrors)) {
            if (Array.isArray(fieldMsgs) && fieldMsgs[0]) {
              msgs.push(fieldMsgs[0]);
            }
          }
        }
      }
      if (msgs.length > 0) {
        message = msgs.join('. ');
      }
    }
    throw new ApiError(
      message,
      res.status,
      json.code || 'REQUEST_FAILED',
      json.details || null
    );
  }

  return json.data;
}

export { performRefresh };
