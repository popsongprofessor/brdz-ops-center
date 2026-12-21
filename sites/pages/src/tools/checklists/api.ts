import type { StationId } from '../../config/stations'

/** Dispatcher lists are per station; the role lists cover both stations ('ALL'). */
export type Scope = StationId | 'ALL'
import { cleanList, makePatch, resolveList, type ChecklistItem, type Done, type ListId } from './lists'

/* Shared storage is /api/checklist (Cloudflare KV). Until that is switched on, or when it can't be
   reached, check-offs and edited lists save on this device only and the page says so. */

export interface Loaded {
  done: Record<string, Done>
  items: ChecklistItem[] | null
  /** Tasks the owner added with "Add task" (kept apart from the list). */
  added: ChecklistItem[]
  /** End-of-day submit for this day (Dispatcher), or null. */
  submitted: Submitted | null
  shared: boolean
}
export interface Submitted { by: string; at: number; note?: string }

const localDone = (st: Scope, d: string, l: ListId) => `brdzChecklist:done:${st}:${d}:${l}`
const localList = (st: Scope, l: ListId) => `brdzChecklist:list:${st}:${l}`
const localSubmit = (st: Scope, d: string, l: ListId) => `brdzChecklist:submit:${st}:${d}:${l}`
const localAdded = (st: Scope, l: ListId) => `brdzChecklist:added:${st}:${l}`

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

function localItems(station: Scope, list: ListId): ChecklistItem[] | null {
  const v = readJson<unknown>(localList(station, list), null)
  return v && (!Array.isArray(v) || v.length) ? resolveList(list, v, station) : null
}

export async function loadChecklist(station: Scope, date: string, list: ListId): Promise<Loaded> {
  const q = new URLSearchParams({ station, date, list }).toString()
  const body = await call(undefined, `?${q}`)
  if (!body) {
    return { done: readJson(localDone(station, date, list), {}), items: localItems(station, list), added: readJson<ChecklistItem[]>(localAdded(station, list), []), submitted: readJson<Submitted | null>(localSubmit(station, date, list), null), shared: false }
  }
  return { done: (body.done as Record<string, Done>) || {}, items: (body.items as ChecklistItem[] | null) || null, added: (body.added as ChecklistItem[]) || [], submitted: (body.submitted as Submitted | null) || null, shared: true }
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

export async function setDone(station: Scope, date: string, list: ListId, id: string, by: string, shared: boolean, extra: { note?: string; missed?: boolean } = {}): Promise<Done | null> {
  const note = (extra.note || '').trim()
  const missed = !!extra.missed
  if (missed && !note) throw new Error('Say why it was not completed.')
  const rec: Done = { by, at: Date.now(), ...(missed ? { missed: true } : {}), ...(note ? { note } : {}) }
  if (shared) {
    const body = await post({ action: 'check', station, date, list, id, by, ...(missed ? { missed: true } : {}), ...(note ? { note } : {}) })
    if (body) return (body.done as Done) || rec
  }
  const all = readJson<Record<string, Done>>(localDone(station, date, list), {})
  if (all[id] && !(all[id]!.missed && !missed)) throw new Error('Already ticked. Only the write-up can be changed.')
  all[id] = rec
  writeJson(localDone(station, date, list), all)
  return rec
}

/** Change only the write-up of a saved tick (who and when stay). */
export async function setNote(station: Scope, date: string, list: ListId, id: string, note: string, shared: boolean): Promise<Done | null> {
  if (shared) {
    const body = await post({ action: 'note', station, date, list, id, note: note.trim() })
    if (body) return (body.done as Done) || null
  }
  const all = readJson<Record<string, Done>>(localDone(station, date, list), {})
  const have = all[id]
  if (!have) return null
  const { note: _old, ...keep } = have
  all[id] = { ...keep, ...(note.trim() ? { note: note.trim() } : {}) }
  writeJson(localDone(station, date, list), all)
  return all[id]!
}

export async function clearDone(station: Scope, date: string, list: ListId, id: string, shared: boolean): Promise<void> {
  if (shared && (await post({ action: 'uncheck', station, date, list, id }, { 'X-Owner-Pin': ownerPin() }))) return
  const all = readJson<Record<string, Done>>(localDone(station, date, list), {})
  delete all[id]
  writeJson(localDone(station, date, list), all)
}

/** items null = back to the starting list. */
export async function saveList(station: Scope, list: ListId, items: ChecklistItem[] | null, shared: boolean): Promise<void> {
  if (shared && (await post({ action: 'save-list', station, list, items: items || [] }, { 'X-Owner-Pin': ownerPin() }))) return
  writeJson(localList(station, list), items && items.length ? makePatch(list, items, station) : null)
}

const NAME_KEY = 'brdzChecklist:name'
export function savedName(): string { try { return localStorage.getItem(NAME_KEY) || '' } catch { return '' } }
export function rememberName(name: string) { try { localStorage.setItem(NAME_KEY, name) } catch { /* blocked */ } }

/** Owner only: add one task (server gives it an id), or delete an added task. Returns the added tasks. */
export async function addTask(station: Scope, list: ListId, item: Partial<ChecklistItem>, shared: boolean): Promise<ChecklistItem[]> {
  if (shared) {
    const body = await post({ action: 'add-task', station, list, item }, { 'X-Owner-Pin': ownerPin() })
    if (body) return (body.added as ChecklistItem[]) || []
  }
  const next = [...readJson<ChecklistItem[]>(localAdded(station, list), []), ...cleanList([{ ...item, id: `a-${Date.now().toString(36)}` } as ChecklistItem])]
  writeJson(localAdded(station, list), next)
  return next
}

export async function removeTask(station: Scope, list: ListId, id: string, shared: boolean): Promise<ChecklistItem[]> {
  if (shared) {
    const body = await post({ action: 'remove-task', station, list, id }, { 'X-Owner-Pin': ownerPin() })
    if (body) return (body.added as ChecklistItem[]) || []
  }
  const next = readJson<ChecklistItem[]>(localAdded(station, list), []).filter((it) => it.id !== id)
  writeJson(localAdded(station, list), next)
  return next
}

/** End-of-day submit. The first submit for a station and day wins; returns the one that stands. */
export async function submitDay(station: Scope, date: string, list: ListId, by: string, note: string, shared: boolean): Promise<Submitted> {
  if (shared) {
    const body = await post({ action: 'submit', station, date, list, by, note })
    if (body) return body.submitted as Submitted
  }
  const have = readJson<Submitted | null>(localSubmit(station, date, list), null)
  if (have) return have
  const rec: Submitted = { by, at: Date.now(), ...(note.trim() ? { note: note.trim() } : {}) }
  writeJson(localSubmit(station, date, list), rec)
  return rec
}
