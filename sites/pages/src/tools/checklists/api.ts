import type { StationId } from '../../config/stations'

/** Dispatcher lists are per station; the role lists cover both stations ('ALL'). */
export type Scope = StationId | 'ALL'
import type { ChecklistItem, Done, ListId } from './lists'

/* Shared storage is /api/checklist (Cloudflare KV). Until that is switched on, or when it can't be
   reached, check-offs and edited lists save on this device only and the page says so. */

export interface Loaded {
  done: Record<string, Done>
  items: ChecklistItem[] | null
  shared: boolean
}

const localDone = (st: Scope, d: string, l: ListId) => `brdzChecklist:done:${st}:${d}:${l}`
const localList = (st: Scope, l: ListId) => `brdzChecklist:list:${st}:${l}`

function readJson<T>(key: string, fallback: T): T {
  try { return (JSON.parse(localStorage.getItem(key) || 'null') as T | null) ?? fallback } catch { return fallback }
}
function writeJson(key: string, value: unknown) {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)) } catch { /* blocked */ }
}

async function call(init?: RequestInit, query = ''): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`/api/checklist${query}`, { cache: 'no-store', ...init })
    const type = res.headers.get('Content-Type') || ''
    if (!type.includes('application/json')) return null // no function here (local dev) -> device only
    const body = (await res.json()) as Record<string, unknown>
    if (res.status === 503 && body.setup) return null
    if (!res.ok) throw new Error(String(body.error || `HTTP ${res.status}`))
    return body
  } catch (err) {
    if (err instanceof TypeError) return null // offline
    throw err
  }
}

export async function loadChecklist(station: Scope, date: string, list: ListId): Promise<Loaded> {
  const q = new URLSearchParams({ station, date, list }).toString()
  const body = await call(undefined, `?${q}`)
  if (!body) {
    return { done: readJson(localDone(station, date, list), {}), items: readJson<ChecklistItem[] | null>(localList(station, list), null), shared: false }
  }
  return { done: (body.done as Record<string, Done>) || {}, items: (body.items as ChecklistItem[] | null) || null, shared: true }
}

const post = (payload: Record<string, unknown>, extra: Record<string, string> = {}) =>
  call({ method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(payload) })

/* Owner PIN (Clifford only edits lists). Kept for this browser tab only. */
const OWNER_KEY = 'brdzOwnerPin'
export function ownerPin(): string { try { return sessionStorage.getItem(OWNER_KEY) || '' } catch { return '' } }
export function forgetOwnerPin() { try { sessionStorage.removeItem(OWNER_KEY) } catch { /* blocked */ } }

/** Checks the owner PIN with the site. Returns '' when it is right, else the reason. */
export async function checkOwnerPin(pin: string): Promise<string> {
  try {
    const res = await fetch('/api/checklist', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': pin }, body: JSON.stringify({ action: 'owner-check' }) })
    if (!(res.headers.get('Content-Type') || '').includes('application/json')) return import.meta.env.DEV ? '' : 'The site could not check the PIN.'
    const body = (await res.json()) as Record<string, unknown>
    if (res.ok && body.owner) { try { sessionStorage.setItem(OWNER_KEY, pin) } catch { /* blocked */ } return '' }
    return String(body.error || `HTTP ${res.status}`)
  } catch {
    return 'The site could not be reached to check the PIN.'
  }
}

export async function setDone(station: Scope, date: string, list: ListId, id: string, by: string, shared: boolean, extra: { note?: string; at?: number } = {}): Promise<Done | null> {
  const note = (extra.note || '').trim()
  const rec: Done = { by, at: extra.at || Date.now(), ...(note ? { note } : {}) }
  if (shared) {
    const body = await post({ action: 'check', station, date, list, id, by, ...(note ? { note } : {}), ...(extra.at ? { at: extra.at } : {}) })
    if (body) return (body.done as Done) || rec
  }
  const all = readJson<Record<string, Done>>(localDone(station, date, list), {})
  all[id] = rec
  writeJson(localDone(station, date, list), all)
  return rec
}

export async function clearDone(station: Scope, date: string, list: ListId, id: string, shared: boolean): Promise<void> {
  if (shared && (await post({ action: 'uncheck', station, date, list, id }))) return
  const all = readJson<Record<string, Done>>(localDone(station, date, list), {})
  delete all[id]
  writeJson(localDone(station, date, list), all)
}

/** items null = back to the starting list. */
export async function saveList(station: Scope, list: ListId, items: ChecklistItem[] | null, shared: boolean): Promise<void> {
  if (shared && (await post({ action: 'save-list', station, list, items: items || [] }, { 'X-Owner-Pin': ownerPin() }))) return
  writeJson(localList(station, list), items)
}

const NAME_KEY = 'brdzChecklist:name'
export function savedName(): string { try { return localStorage.getItem(NAME_KEY) || '' } catch { return '' } }
export function rememberName(name: string) { try { localStorage.setItem(NAME_KEY, name) } catch { /* blocked */ } }
