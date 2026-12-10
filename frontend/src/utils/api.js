/**
 * Calls to the BlockID backend (proxied by Vite to port 4000). The session lives in an
 * httpOnly cookie, so this file never sees or stores a token.
 */
export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Backend not reachable. Start it with: npm run backend')
  }
  const type = res.headers.get('content-type') || ''
  const data = type.includes('json') ? await res.json().catch(() => null) : null
  if (!res.ok) {
    // The dev proxy answers 502/504 (or 500 with no JSON) when the backend is down.
    if (!data && res.status >= 500) throw new ApiError(0, 'Backend not reachable. Start it with: npm run backend')
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`)
  }
  return data
}
