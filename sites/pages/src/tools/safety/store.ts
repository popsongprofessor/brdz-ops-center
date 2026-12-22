import { useCallback, useEffect, useRef, useState } from 'react'
import type { Batch, Data, Draft } from './rules'
import { sampleData } from './sample'

/* Shared storage is /api/safety (Cloudflare D1), behind the HR PIN. Every change is sent as the records it touched, each
   with the revision it was made from, so two people can't silently overwrite each other. demo = sample data in this browser. */

export const TOKEN_KEY = 'brdzHrToken', WHO_KEY = 'brdzHrWho'   // the same session the other HR tools use
const DEMO_KEY = 'brdzSafetyDraft:v3'
type Kind = 'hit' | 'driver' | 'set' | 'batch' | 'owed' | 'draft' | 'settings'
interface Row { kind: Kind; id: string; rev: number; rec: unknown }
export interface Change { kind: Kind; id: string; rec: unknown }

const EMPTY: Data = { drivers: [], hits: [], sets: [], batches: [], owed: [], drafts: {}, deferByDefault: true, sender: 'Wes' }
const read = (s: Storage, k: string) => { try { return s.getItem(k) || '' } catch { return '' } }

export function fromRows(rows: Row[]): Data {
  const of = <T,>(kind: Kind) => rows.filter((r) => r.kind === kind && r.rec).map((r) => r.rec as T)
  const settings = of<{ deferByDefault?: boolean; sender?: string }>('settings')[0] || {}
  return { drivers: of('driver'), hits: of('hit'), sets: of('set'), batches: of('batch'), owed: of('owed'),
    drafts: Object.fromEntries(rows.filter((r) => r.kind === 'draft' && r.rec).map((r) => [r.id, r.rec as Draft])),
    deferByDefault: settings.deferByDefault ?? true, sender: settings.sender ?? 'Wes' }
}
function flat(d: Data): Map<string, Change> {
  const m = new Map<string, Change>(), put = (kind: Kind, id: string, rec: unknown) => m.set(`${kind}:${id}`, { kind, id, rec })
  d.drivers.forEach((x) => put('driver', x.id, x)); d.hits.forEach((x) => put('hit', x.id, x)); d.sets.forEach((x) => put('set', x.id, x))
  d.batches.forEach((x) => put('batch', x.id, x)); d.owed.forEach((x) => put('owed', x.id, x))
  Object.entries(d.drafts).forEach(([id, x]) => put('draft', id, x))
  put('settings', 'main', { deferByDefault: d.deferByDefault, sender: d.sender })
  return m
}
/** Records that differ between two states. Untouched records keep their identity, so only real edits are compared. */
export function changesBetween(a: Data, b: Data): Change[] {
  const was = flat(a), now = flat(b), out: Change[] = []
  for (const [k, c] of now) { const o = was.get(k); if (!o || (o.rec !== c.rec && JSON.stringify(o.rec) !== JSON.stringify(c.rec))) out.push(c) }
  for (const [k, c] of was) if (!now.has(k)) out.push({ ...c, rec: null })
  return out
}

class AuthError extends Error {}
async function api(init: RequestInit = {}, query = ''): Promise<Record<string, unknown>> {
  const res = await fetch(`/api/safety${query}`, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', 'X-Hr-Token': read(sessionStorage, TOKEN_KEY), 'X-Hr-Who': encodeURIComponent(read(localStorage, WHO_KEY)), ...init.headers } })
  const body = (res.headers.get('Content-Type') || '').includes('json') ? ((await res.json()) as Record<string, unknown>) : { error: `The server did not answer as expected (${res.status}). Reload the page.` }
  if (body.auth) throw new AuthError(String(body.error))
  if (!res.ok || body.error) throw Object.assign(new Error(String(body.error || `HTTP ${res.status}`)), { conflict: !!body.conflict })
  return body
}

export interface Store {
  state: 'loading' | 'locked' | 'ready' | 'failed'
  data: Data
  update: (fn: (d: Data) => Data) => void
  saving: boolean
  error: string
  who: string
  signIn: (who: string, pin: string) => Promise<void>
  reload: () => void
  batch: (id: string) => Promise<Batch | null>
}

export function useDemoStore(today: string): Store {
  const [data, setData] = useState<Data>(() => {
    try { const v = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null') as Data | null; if (v?.hits) return v } catch { /* blocked */ }
    return sampleData(today)
  })
  useEffect(() => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(data)) } catch { /* blocked */ } }, [data])
  return { state: 'ready', data, update: setData, saving: false, error: '', who: '', signIn: async () => {}, reload: () => setData(sampleData(today)), batch: async (id) => data.batches.find((b) => b.id === id) || null }
}

const WAIT_MS = 600

export function useSharedStore(): Store {
  const [state, setState] = useState<Store['state']>(() => (read(sessionStorage, TOKEN_KEY) ? 'loading' : 'locked'))
  const [data, setData] = useState<Data>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [who, setWho] = useState('')
  const live = useRef<Data>(EMPTY), saved = useRef<Data>(EMPTY), revs = useRef(new Map<string, number>())
  const flushRef = useRef<() => Promise<void>>(async () => {})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), busy = useRef(false)

  const load = useCallback(async (note = '') => {
    try {
      const body = await api(), rows = body.records as Row[], next = fromRows(rows)
      revs.current = new Map(rows.map((r) => [`${r.kind}:${r.id}`, r.rev]))
      live.current = saved.current = next
      setData(next); setWho(String(body.who || '')); setError(note); setState('ready')
    } catch (e) {
      if (e instanceof AuthError) { try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* blocked */ } setState('locked') }
      else { setError((e as Error).message); setState((s) => (s === 'ready' ? s : 'failed')) }
    }
  }, [])

  const flush = useCallback(async () => {
    clearTimeout(timer.current); timer.current = undefined
    if (busy.current) return
    const target = live.current, changes = changesBetween(saved.current, target)
    if (!changes.length) { setSaving(false); return }
    busy.current = true
    let again = false
    try {
      await api({ method: 'POST', keepalive: JSON.stringify(changes).length < 50000, body: JSON.stringify({ action: 'save', changes: changes.map((c) => ({ ...c, rev: revs.current.get(`${c.kind}:${c.id}`) || 0 })) }) })
      for (const c of changes) revs.current.set(`${c.kind}:${c.id}`, (revs.current.get(`${c.kind}:${c.id}`) || 0) + 1)
      saved.current = target
      setError('')
      busy.current = false
      if (live.current !== target) again = true; else setSaving(false)
    } catch (e) {
      busy.current = false; setSaving(false)
      if ((e as { conflict?: boolean }).conflict) await load('Someone else changed this at the same time, so the latest version was loaded. Check it and redo your last step.')
      else if (e instanceof AuthError) { try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* blocked */ } setState('locked'); setError('Your HR session ended before the last change was saved. Sign in to save it.') }
      else setError(`Not saved: ${(e as Error).message}`)
    }
    if (again) timer.current = setTimeout(() => { void flushRef.current() }, 0)
  }, [load])
  useEffect(() => { flushRef.current = flush }, [flush])

  const update = useCallback((fn: (d: Data) => Data) => {
    live.current = fn(live.current)
    setData(live.current); setSaving(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush() }, WAIT_MS)
  }, [flush])

  useEffect(() => { if (!read(sessionStorage, TOKEN_KEY)) return; const t = setTimeout(() => { void load() }, 0); return () => clearTimeout(t) }, [load])
  useEffect(() => {
    // Leaving saves at once; coming back shows what others did, unless something here is still unsaved.
    const seen = () => {
      if (document.visibilityState === 'hidden') { if (timer.current) void flush() }
      else if (!timer.current && !busy.current && live.current === saved.current && read(sessionStorage, TOKEN_KEY)) void load()
    }
    document.addEventListener('visibilitychange', seen)
    return () => { document.removeEventListener('visibilitychange', seen); if (timer.current) void flush() }
  }, [flush, load])

  async function signIn(name: string, pin: string) {
    const body = await api({ method: 'POST', body: JSON.stringify({ action: 'login', who: name, pin }) })
    try { sessionStorage.setItem(TOKEN_KEY, String(body.token)); localStorage.setItem(WHO_KEY, String(body.who)) } catch { /* blocked */ }
    // Work left unsaved by an expired session is sent first; otherwise load fresh.
    if (live.current !== saved.current) { setWho(String(body.who)); setState('ready'); setSaving(true); await flush() } else { setState('loading'); await load() }
  }
  return { state, data, update, saving, error, who, signIn, reload: () => { if (live.current !== saved.current) void flush(); else void load() }, batch: async (id) => live.current.batches.find((b) => b.id === id && b.text) || ((await api({}, `?batch=${encodeURIComponent(id)}`)).batch as Batch | null) }
}
