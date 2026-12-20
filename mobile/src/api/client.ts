import type { AuthTokens, ApiErrorBody } from '@chat/shared';
import { API_URL } from '../config';

/** Error type thrown by every API call. `code` matches the backend error codes. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }

  get isOffline(): boolean {
    return this.code === 'NETWORK_ERROR' || this.code === 'TIMEOUT';
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

interface ApiClientConfig {
  getTokens: () => AuthTokens | null;
  saveTokens: (tokens: AuthTokens | null) => void;
  onSessionExpired: () => void;
}

let clientConfig: ApiClientConfig = {
  getTokens: () => null,
  saveTokens: () => undefined,
  onSessionExpired: () => undefined,
};

/** Wired once by the auth store so this module has no dependency on React state. */
export function configureApiClient(next: ApiClientConfig): void {
  clientConfig = next;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 180_000;

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    fetch(url, { ...init, signal: controller.signal })
      .then((response) => {
        clearTimeout(timer);
        resolve(response);
      })
      .catch((error: unknown) => {
        clearTimeout(timer);
        if (controller.signal.aborted) {
          reject(new ApiError(0, 'TIMEOUT', 'The request timed out'));
          return;
        }
        reject(new ApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Network request failed'));
      });
  });
}

async function readError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as Partial<ApiErrorBody>;
    const code = body.error?.code ?? 'INTERNAL_ERROR';
    const message = body.error?.message ?? `Request failed with status ${response.status}`;
    return new ApiError(response.status, code, message, body.error?.details);
  } catch {
    return new ApiError(response.status, response.status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR', `Request failed with status ${response.status}`);
  }
}

let refreshInFlight: Promise<AuthTokens | null> | null = null;

/** Rotate the refresh token. Concurrent callers share one request. */
export async function refreshSession(): Promise<AuthTokens | null> {
  const current = clientConfig.getTokens();
  if (!current?.refreshToken) return null;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await fetchWithTimeout(
          `${API_URL}/api/auth/refresh`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ refreshToken: current.refreshToken }),
          },
          DEFAULT_TIMEOUT_MS,
        );
        if (!response.ok) return null;
        const data = (await response.json()) as AuthTokens & { user?: unknown };
        if (typeof data.accessToken !== 'string' || typeof data.refreshToken !== 'string') return null;
        const tokens: AuthTokens = {
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          accessTokenExpiresAt: data.accessTokenExpiresAt,
        };
        clientConfig.saveTokens(tokens);
        return tokens;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
}

async function send(path: string, options: RequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetchWithTimeout(
    `${API_URL}${path}`,
    {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    },
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
}

/** JSON request with bearer auth, automatic token refresh and typed errors. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const useAuth = options.auth !== false;
  const tokens = clientConfig.getTokens();
  if (useAuth && !tokens?.accessToken) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Not signed in');
  }

  let response = await send(path, options, useAuth ? (tokens?.accessToken ?? null) : null);

  if (response.status === 401 && useAuth) {
    const refreshed = await refreshSession();
    if (!refreshed) {
      clientConfig.onSessionExpired();
      throw new ApiError(401, 'TOKEN_EXPIRED', 'Your session expired');
    }
    response = await send(path, options, refreshed.accessToken);
    if (response.status === 401) {
      clientConfig.onSessionExpired();
      throw new ApiError(401, 'TOKEN_EXPIRED', 'Your session expired');
    }
  }

  if (!response.ok) throw readError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(500, 'INTERNAL_ERROR', 'The server returned an invalid response');
  }
}

export interface UploadFile {
  uri: string;
  name: string;
  type: string;
}

/**
 * Multipart upload with progress. Uses XMLHttpRequest because React Native's
 * fetch does not report upload progress.
 */
export async function apiUpload<T>(
  path: string,
  file: UploadFile,
  fields: Record<string, string>,
  onProgress?: (ratio: number) => void,
  allowRetry = true,
): Promise<T> {
  const tokens = clientConfig.getTokens();
  if (!tokens?.accessToken) throw new ApiError(401, 'UNAUTHORIZED', 'Not signed in');

  const response = await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${tokens.accessToken}`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new ApiError(0, 'NETWORK_ERROR', 'Upload failed. Check your connection.'));
    xhr.ontimeout = () => reject(new ApiError(0, 'TIMEOUT', 'The upload timed out'));
    xhr.onabort = () => reject(new ApiError(0, 'CANCELLED', 'Upload cancelled'));

    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    // React Native's FormData accepts { uri, name, type } for files.
    form.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
    xhr.send(form);
  });

  if (response.status === 401 && allowRetry) {
    const refreshed = await refreshSession();
    if (refreshed) return apiUpload<T>(path, file, fields, onProgress, false);
    clientConfig.onSessionExpired();
    throw new ApiError(401, 'TOKEN_EXPIRED', 'Your session expired');
  }
  if (response.status < 200 || response.status >= 300) {
    let code = 'INTERNAL_ERROR';
    let message = `Upload failed with status ${response.status}`;
    let details: unknown;
    try {
      const body = JSON.parse(response.text) as Partial<ApiErrorBody>;
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
      details = body.error?.details;
    } catch {
      // keep defaults
    }
    throw new ApiError(response.status, code, message, details);
  }
  try {
    return JSON.parse(response.text) as T;
  } catch {
    throw new ApiError(500, 'INTERNAL_ERROR', 'The server returned an invalid response');
  }
}
