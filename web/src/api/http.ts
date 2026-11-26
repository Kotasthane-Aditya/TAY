import type { ApiErrorBody, ErrorCode } from './contracts'
import { env } from '@/config/env'
import { tokenStorage } from '@/lib/tokenStorage'
import { connectivity } from '@/offline/connectivity'
import { t } from '@/i18n'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export class ApiError extends Error {
  status: number
  code: ErrorCode | 'NETWORK' | 'OFFLINE'
  fields?: Record<string, string>
  current?: unknown
  /** The message as the server sent it (English). `message` is shown to people in the interface language; use `original` to match on text. */
  original?: string

  constructor(status: number, code: ApiError['code'], message: string, extra?: { fields?: Record<string, string>; current?: unknown }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = extra?.fields
    this.current = extra?.current
  }

  /** True when retrying later may succeed (used by the offline outbox). */
  get retryable() {
    return this.code === 'OFFLINE' || this.code === 'NETWORK' || this.status >= 500 || this.status === 429
  }
}

export interface RequestOptions {
  body?: unknown
  query?: Record<string, unknown>
  /** Send as multipart (file uploads). */
  form?: FormData
  signal?: AbortSignal
}

/** Handler signature shared with the in-process mock server. */
export type MockHandler = (req: { method: HttpMethod; path: string; query: Record<string, unknown>; body: unknown; token?: string }) => Promise<{ status: number; body: unknown }>

let mockHandler: MockHandler | null = null
async function getMock(): Promise<MockHandler> {
  if (!mockHandler) mockHandler = (await import('./mock/server')).handle
  return mockHandler
}

let onUnauthenticated: (() => void) | null = null
export function setUnauthenticatedHandler(fn: () => void) {
  onUnauthenticated = fn
}

function buildQuery(query?: Record<string, unknown>) {
  if (!query) return ''
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) v.forEach((x) => params.append(k, String(x)))
    else params.append(k, String(v))
  }
  const s = params.toString()
  return s ? `?${s}` : ''
}

function toError(status: number, body: unknown): ApiError {
  const err = (body as ApiErrorBody | undefined)?.error
  // The API (and the mock server) answer in English: show them in the interface language (unknown / dynamic text stays English).
  if (err) {
    const fields = err.fields ? Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k, typeof v === 'string' ? t(v) : v])) : undefined
    const e = new ApiError(status, err.code, t(err.message), { fields, current: err.current })
    e.original = err.message
    return e
  }
  return new ApiError(status, 'INTERNAL', t('Request failed ({status})', { status }))
}

// Access tokens are short-lived (15 min on the real API). On 401 we exchange the refresh token once —
// concurrent requests share the same in-flight refresh — then retry the original request.
let refreshing: Promise<boolean> | null = null

async function refreshSession(): Promise<boolean> {
  const refreshToken = tokenStorage.getRefresh()
  if (!refreshToken || env.useMock) return false
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${env.apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
      if (!res.ok) return false
      const s = (await res.json()) as { accessToken: string; refreshToken: string }
      tokenStorage.set(s.accessToken, s.refreshToken)
      return true
    } catch {
      return false
    } finally {
      setTimeout(() => (refreshing = null), 0)
    }
  })()
  return refreshing
}

export async function request<T>(method: HttpMethod, path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  if (!connectivity.isOnline()) throw new ApiError(0, 'OFFLINE', t('You are offline'))
  const token = tokenStorage.getAccess()

  let status: number
  let body: unknown

  if (env.useMock) {
    const handler = await getMock()
    let payload = opts.body
    if (opts.form) payload = Object.fromEntries(opts.form.entries())
    const res = await handler({ method, path, query: opts.query ?? {}, body: payload, token: token ?? undefined })
    status = res.status
    body = res.body
  } else {
    let res: Response
    try {
      res = await fetch(`${env.apiBaseUrl}${path}${buildQuery(opts.query)}`, {
        method,
        signal: opts.signal,
        headers: {
          Accept: 'application/json',
          // Only declare JSON when there is a body: the real API rejects `Content-Type: application/json` with an empty body (DELETE).
          ...(opts.form || opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      })
    } catch {
      throw new ApiError(0, 'NETWORK', t('Network error — check your connection'))
    }
    status = res.status
    body = res.status === 204 ? undefined : await res.json().catch(() => undefined)
  }

  if (status === 401 && !path.startsWith('/auth/')) {
    if (!retried && (await refreshSession())) return request<T>(method, path, opts, true)
    onUnauthenticated?.()
  }
  if (status >= 400) throw toError(status, body)
  return body as T
}

export const http = {
  get: <T>(path: string, query?: Record<string, unknown>) => request<T>('GET', path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, { form }),
}
