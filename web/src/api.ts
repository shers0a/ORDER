/** Names this tab to the server, so the live feed doesn't echo the tab's own changes back to it. */
export const clientId = Math.random().toString(36).slice(2, 12)

/** An API failure. `fields` holds validation error codes per field, e.g. { username: ['taken'] }. */
export class ApiError extends Error {
  readonly status: number
  readonly fields: Record<string, string[]>

  constructor(status: number, fields: Record<string, string[]>) {
    super(`HTTP ${status}`)
    this.status = status
    this.fields = fields
  }

  /** The first error code for a field, or for the whole request when it was not a validation error. */
  code(field?: string): string | undefined {
    if (field) return this.fields[field]?.[0]
    if (this.status === 0) return 'offline'
    if (this.status === 404) return 'not_found'
    if (this.status === 429) return 'rate_limited'
    return Object.values(this.fields)[0]?.[0] ?? 'generic'
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? { 'X-Client': clientId } : { 'X-Client': clientId, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, {}) // network down: tunnel or VPN not connected
  }

  if (!res.ok) {
    let fields: Record<string, string[]> = {}
    try {
      const problem = await res.json()
      fields = problem?.errors ?? {}
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, fields)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  del: (url: string) => request<void>('DELETE', url),
}
