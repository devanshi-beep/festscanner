export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function apiUrl(path) {
  return path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
}

let accessToken = null;
let refreshPromise = null;
let refreshDefinitivelyFailed = false;
let sessionInvalidatedHandler = null;

export function setAccessToken(token) {
  accessToken = token || null;
  if (token) {
    refreshDefinitivelyFailed = false;
  }
}

export function markSessionLoggedOut() {
  accessToken = null;
  refreshDefinitivelyFailed = true;
}

export function setSessionInvalidatedHandler(handler) {
  sessionInvalidatedHandler = typeof handler === 'function' ? handler : null;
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

function shouldAttemptSilentRefresh(path) {
  const cleanPath = String(path || '');
  const publicAuthPrefixes = [
    '/api/auth/login',
    '/api/auth/refresh',
    '/api/auth/logout',
    '/api/auth/register',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/volunteer/request-reset',
  ];
  return !publicAuthPrefixes.some((prefix) => cleanPath.startsWith(prefix));
}

async function performRefresh({ force = false } = {}) {
  if (refreshDefinitivelyFailed && !force) {
    return null;
  }

  if (!refreshPromise) {
    refreshPromise = fetch(apiUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) {
          const hadAccessToken = Boolean(accessToken);
          accessToken = null;
          if (res.status === 401 || res.status === 403) {
            refreshDefinitivelyFailed = true;
            if (hadAccessToken) {
              sessionInvalidatedHandler?.();
            }
          }
          return null;
        }
        const json = await res.json();
        const token = json?.data?.accessToken || null;
        setAccessToken(token);
        if (!token) {
          refreshDefinitivelyFailed = true;
        }
        return token;
      })
      .catch(() => {
        // Keep refresh possible once transient network failure clears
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

  let res;
  try {
    res = await fetch(apiUrl(path), {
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
  } catch {
    throw new ApiError(
      'Unable to reach the server. Check your internet connection and try again.',
      0,
      'NETWORK_ERROR'
    );
  }

  // Attempt silent refresh once on expired access token for protected routes
  if (res.status === 401 && retry && shouldAttemptSilentRefresh(path)) {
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
