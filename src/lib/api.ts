const API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  driverToken?: string | null
  jobToken?: string | null
  adminKey?: string | null
  signal?: AbortSignal
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  if (options.driverToken) headers.set('Authorization', `Bearer ${options.driverToken}`)
  if (options.jobToken) headers.set('x-job-token', options.jobToken)
  if (options.adminKey) headers.set('x-admin-key', options.adminKey)

  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('Could not reach EasyRide. Check your connection and try again.', 0)
  }

  const payload = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw new ApiError(payload.error || 'Request failed', response.status)
  return payload as T
}

export { API_URL }

