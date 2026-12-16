export class ScriptError extends Error {
  auth = false
  constructor(message: string, auth = false) {
    super(message)
    this.auth = auth
  }
}

export async function scriptGetFull(url: string, key: string, action: string): Promise<Record<string, unknown>> {
  const endpoint = `${url}?key=${encodeURIComponent(key)}${action ? `&action=${encodeURIComponent(action)}` : ''}&t=${Date.now()}`
  const response = await fetch(endpoint)
  const body = await response.json() as Record<string, unknown>
  if (body.ok === false) throw new ScriptError(String(body.error || 'Request failed'))
  return body
}

export async function scriptGet(url: string, key: string, action: string): Promise<unknown> {
  const body = await scriptGetFull(url, key, action)
  return body.data
}

export async function scriptPost(url: string, key: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...body, key }),
  })
  const parsed = await response.json() as Record<string, unknown>
  if (parsed.ok === false) throw new ScriptError(String(parsed.error || 'Request failed'))
  return parsed
}

export async function pinPost(url: string, action: string, token: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, token, ...body }),
  })
  const parsed = await response.json() as Record<string, unknown>
  if (parsed.error === 'auth') throw new ScriptError(String(parsed.message || 'Please sign in again.'), true)
  return parsed
}
