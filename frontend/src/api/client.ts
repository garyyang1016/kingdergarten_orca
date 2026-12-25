import { ApiError, type ApiEnvelope, type ApiErrorEnvelope, type ApiResult, type PagedEnvelope, type PagedResult } from '../types/api';
import type { AuthTokenResponse } from '../types/entities';
import { getMessages } from '../i18n';

const API_BASE = '/api/v1';

let accessToken: string | null = null;
let refreshPromise: Promise<AuthTokenResponse | null> | null = null;
let authExpiredListener: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setOnAuthExpired(listener: (() => void) | null): void {
  authExpiredListener = listener;
}

function classifyStatus(status: number): ApiError['kind'] {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status === 400 || status === 422) return 'validation';
  if (status === 502 || status === 503 || status === 504) return 'offline';
  return 'http';
}

function isLikelyProxyOffline(res: Response, text: string): boolean {
  if (res.status === 502 || res.status === 503 || res.status === 504) return true;
  if (res.status === 500 && !text.trim().startsWith('{')) return true;
  // Static SPA fallback returns HTML for missing /api routes
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html') && !text.trim().startsWith('{')) return true;
  return false;
}

function defaultOfflineError(status = 0): ApiError {
  const t = getMessages();
  return new ApiError({
    message: t.common.offlineTitle + '：' + t.common.offlineDesc,
    kind: 'offline',
    status,
    code: 'API_OFFLINE',
  });
}

function parseErrorFromText(res: Response, text: string): ApiError {
  if (isLikelyProxyOffline(res, text)) {
    return defaultOfflineError(res.status);
  }
  try {
    const parsed = JSON.parse(text) as Partial<ApiErrorEnvelope>;
    if (parsed && parsed.error && typeof parsed.error.message === 'string') {
      return new ApiError({
        message: parsed.error.message,
        kind: classifyStatus(res.status),
        status: res.status,
        code: parsed.error.code || `HTTP_${res.status}`,
        requestId: parsed.request_id,
        details: parsed.error.details,
      });
    }
  } catch {
    // Non-JSON error response
  }
  return new ApiError({
    message: `請求失敗（HTTP ${res.status}）`,
    kind: classifyStatus(res.status),
    status: res.status,
    code: `HTTP_${res.status}`,
  });
}

export async function refreshSessionSingleFlight(): Promise<AuthTokenResponse | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
      });
      const text = await res.text();
      if (!res.ok) {
        if (isLikelyProxyOffline(res, text)) {
          throw defaultOfflineError(res.status);
        }
        setAccessToken(null);
        return null;
      }
      const parsed = JSON.parse(text) as ApiEnvelope<AuthTokenResponse>;
      if (parsed?.data?.access_token) {
        setAccessToken(parsed.data.access_token);
        return parsed.data;
      }
      return null;
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        throw err;
      }
      if (err instanceof TypeError) {
        throw defaultOfflineError(0);
      }
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  isFormData?: boolean;
  auth?: boolean;
  skipRefresh?: boolean;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

async function performFetch(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  let body: BodyInit | undefined;
  if (options.isFormData && options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  if (options.auth !== false && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  try {
    return await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw defaultOfflineError(0);
  }
}

export async function requestEnvelope<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  let res = await performFetch(path, options);

  if (res.status === 401 && options.auth !== false && !options.skipRefresh && path !== '/auth/refresh' && path !== '/auth/login') {
    let refreshed: AuthTokenResponse | null = null;
    try {
      refreshed = await refreshSessionSingleFlight();
    } catch {
      refreshed = null;
    }
    if (refreshed?.access_token) {
      res = await performFetch(path, options);
    } else {
      setAccessToken(null);
      authExpiredListener?.();
    }
  }

  if (res.status === 204) {
    return { data: undefined as T, requestId: '' };
  }

  const text = await res.text();
  if (!res.ok) {
    throw parseErrorFromText(res, text);
  }

  if (!text.trim()) {
    return { data: undefined as T, requestId: '' };
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html') && !text.trim().startsWith('{')) {
    throw defaultOfflineError(res.status);
  }

  try {
    const parsed = JSON.parse(text) as ApiEnvelope<T>;
    return {
      data: parsed.data,
      meta: parsed.meta,
      requestId: parsed.request_id || '',
    };
  } catch {
    throw new ApiError({
      message: '伺服器回傳格式異常（非有效 JSON）',
      kind: 'http',
      status: res.status,
      code: 'INVALID_RESPONSE',
    });
  }
}

export async function requestPaged<T>(path: string, options: RequestOptions = {}): Promise<PagedResult<T>> {
  let res = await performFetch(path, options);

  if (res.status === 401 && options.auth !== false && !options.skipRefresh) {
    let refreshed: AuthTokenResponse | null = null;
    try {
      refreshed = await refreshSessionSingleFlight();
    } catch {
      refreshed = null;
    }
    if (refreshed?.access_token) {
      res = await performFetch(path, options);
    } else {
      setAccessToken(null);
      authExpiredListener?.();
    }
  }

  const text = await res.text();
  if (!res.ok) {
    throw parseErrorFromText(res, text);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html') && !text.trim().startsWith('{')) {
    throw defaultOfflineError(res.status);
  }

  const parsed = JSON.parse(text) as PagedEnvelope<T>;
  return {
    data: Array.isArray(parsed.data) ? parsed.data : [],
    meta: parsed.meta ?? {
      page: 1,
      page_size: 20,
      total: Array.isArray(parsed.data) ? parsed.data.length : 0,
      total_pages: 1,
    },
    requestId: parsed.request_id || '',
  };
}

export async function requestData<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await requestEnvelope<T>(path, options);
  return res.data;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}
