import { ApiError } from './errors';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5555/api/v1';

export interface AuthSession {
  accessToken: string;
  expiresIn: number;
  user: { id: string; email: string; createdAt: string };
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Called when the session cannot be restored (refresh failed). */
  onUnauthenticated?: () => void;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Skip the bearer token and the refresh-on-401 retry (auth endpoints). */
  anonymous?: boolean;
}

/**
 * Typed fetch wrapper.
 * - The access token lives only in memory (never localStorage).
 * - The refresh token is an httpOnly cookie the browser sends to /auth/* (credentials: 'include').
 * - On 401, performs ONE shared refresh for all concurrent requests, then retries each once.
 */
export class ApiClient {
  private accessToken: string | null = null;
  private refreshing: Promise<AuthSession | null> | null = null;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private unauthenticatedHandler: (() => void) | undefined;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? API_URL;
    this.fetchImpl = options.fetch ?? ((...args) => fetch(...args));
    this.unauthenticatedHandler = options.onUnauthenticated;
  }

  /** Registers the handler for a session that can no longer be restored; returns an unsubscribe function. */
  onUnauthenticated(handler: () => void): () => void {
    this.unauthenticatedHandler = handler;
    return () => {
      if (this.unauthenticatedHandler === handler) this.unauthenticatedHandler = undefined;
    };
  }

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  hasAccessToken(): boolean {
    return this.accessToken !== null;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const res = await this.send(path, options);
    if (res.status === 401 && !options.anonymous) {
      const session = await this.refresh();
      if (!session) {
        this.unauthenticatedHandler?.();
        throw await ApiError.fromResponse(res);
      }
      return this.parse<T>(await this.send(path, options));
    }
    return this.parse<T>(res);
  }

  get<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: 'POST', body });
  }

  patch<T>(path: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: 'PATCH', body });
  }

  put<T>(path: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: 'PUT', body });
  }

  delete<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }

  /** Binary download (e.g. PDF) with the same auth + refresh behaviour as JSON requests. */
  async blob(path: string): Promise<{ blob: Blob; filename: string | null }> {
    let res = await this.send(path, { method: 'GET' });
    if (res.status === 401) {
      const session = await this.refresh();
      if (!session) {
        this.unauthenticatedHandler?.();
        throw await ApiError.fromResponse(res);
      }
      res = await this.send(path, { method: 'GET' });
    }
    if (!res.ok) throw await ApiError.fromResponse(res);
    return { blob: await res.blob(), filename: filenameFromDisposition(res.headers.get('content-disposition')) };
  }

  /** Exchanges the refresh cookie for a new session. Concurrent callers share one network call. */
  refresh(): Promise<AuthSession | null> {
    if (!this.refreshing) {
      this.refreshing = this.doRefresh().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  private async doRefresh(): Promise<AuthSession | null> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'fetch' },
      });
      if (!res.ok) {
        this.accessToken = null;
        return null;
      }
      const session = (await res.json()) as AuthSession;
      this.accessToken = session.accessToken;
      return session;
    } catch {
      this.accessToken = null;
      return null;
    }
  }

  private send(path: string, { body, anonymous, headers, ...init }: RequestOptions): Promise<Response> {
    const h = new Headers(headers);
    h.set('X-Requested-With', 'fetch');
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    if (body !== undefined && !isForm) h.set('Content-Type', 'application/json');
    if (!anonymous && this.accessToken) h.set('Authorization', `Bearer ${this.accessToken}`);
    return this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: h,
      credentials: 'include',
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  }

  private async parse<T>(res: Response): Promise<T> {
    if (!res.ok) throw await ApiError.fromResponse(res);
    if (res.status === 204) return undefined as T;
    const type = res.headers.get('content-type') ?? '';
    return (type.includes('application/json') ? res.json() : res.text()) as Promise<T>;
  }
}

/** RFC 6266: prefers filename*=UTF-8''…, then filename="…" or an unquoted token. */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const extended = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)?.[1];
  if (extended) {
    try {
      return decodeURIComponent(extended.trim());
    } catch {
      // fall through to the plain parameter
    }
  }
  return /filename\s*=\s*"([^"]*)"/i.exec(header)?.[1] ?? /filename\s*=\s*([^;\s]+)/i.exec(header)?.[1] ?? null;
}
