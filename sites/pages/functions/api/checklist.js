/**
 * Checklists category (Clifford, 2026-12-21): Dispatcher (per station), Ops Manager, Performance
 * Coordinator, HR Manager (station=ALL). Shared check-offs and lists.
 *
 * GET  /api/checklist?station=DII4&date=2026-12-21&list=dispatcher
 *      -> { done: { [itemId]: { by, at, note } }, items: [...] | null }   (items null = use the starting list)
 * POST /api/checklist  JSON
 *      { action: 'check',   station, date, list, id, by, note? }
 *      { action: 'uncheck', station, date, list, id }
 *      { action: 'save-list', station, list, items }      (items [] = back to the starting list)
 *
 * Runs behind the site PIN (functions/_middleware.js).
 * Storage: a Workers KV namespace bound to this Pages project as CHECKLISTS.
 * Each check-off is its own key, so two people ticking at once never overwrite each other.
 * Check-offs are kept 400 days.
 */

const LISTS = new Set(['dispatcher', 'ops-manager', 'performance-coordinator', 'hr-manager'])
const PER_STATION = new Set(['dispatcher'])
const KEEP_S = 400 * 24 * 3600

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const noStore = () => json({ error: 'Shared checklist storage is not switched on yet (KV binding CHECKLISTS).', setup: true }, 503)

function base(p) {
  const station = String(p.station || '').toUpperCase()
  const list = String(p.list || '')
  if (!LISTS.has(list)) return { error: 'unknown list' }
  if (PER_STATION.has(list) ? !/^DII[45]$/.test(station) : station !== 'ALL') return { error: PER_STATION.has(list) ? 'station must be DII4 or DII5' : 'station must be ALL for this list' }
  return { station, list }
}
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))
const okId = (id) => /^[\w-]{1,40}$/.test(String(id || ''))
const doneKey = (s, d, l, id) => `done:${s}:${d}:${l}:${id || ''}`
const listKey = (s, l) => `list:${s}:${l}`

export async function onRequestGet({ request, env }) {
  if (!env.CHECKLISTS) return noStore()
  const q = Object.fromEntries(new URL(request.url).searchParams)
  const b = base(q)
  if (b.error) return json({ error: b.error }, 400)
  if (!okDate(q.date)) return json({ error: 'date must be YYYY-MM-DD' }, 400)
  const done = {}
  let cursor
  do {
    const page = await env.CHECKLISTS.list({ prefix: doneKey(b.station, q.date, b.list), cursor })
    for (const k of page.keys) {
      const id = k.name.slice(k.name.lastIndexOf(':') + 1)
      if (k.metadata && typeof k.metadata === 'object') done[id] = k.metadata
      else { const v = await env.CHECKLISTS.get(k.name, 'json'); if (v) done[id] = v }
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  const items = await env.CHECKLISTS.get(listKey(b.station, b.list), 'json')
  return json({ done, items: Array.isArray(items) && items.length ? items : null })
}

export async function onRequestPost({ request, env }) {
  if (!env.CHECKLISTS) return noStore()
  let p
  try { p = await request.json() } catch { return json({ error: 'body must be JSON' }, 400) }
  const b = base(p || {})
  if (b.error) return json({ error: b.error }, 400)

  if (p.action === 'check' || p.action === 'uncheck') {
    if (!okDate(p.date)) return json({ error: 'date must be YYYY-MM-DD' }, 400)
    if (!okId(p.id)) return json({ error: 'bad item id' }, 400)
    const key = doneKey(b.station, p.date, b.list, p.id)
    if (p.action === 'uncheck') { await env.CHECKLISTS.delete(key); return json({ ok: true }) }
    const by = String(p.by || '').trim().slice(0, 40)
    if (!by) return json({ error: 'say who did it' }, 400)
    const rec = { by, at: Date.now(), ...(p.note ? { note: String(p.note).slice(0, 200) } : {}) }
    await env.CHECKLISTS.put(key, JSON.stringify(rec), { metadata: rec, expirationTtl: KEEP_S })
    return json({ ok: true, done: rec })
  }

  if (p.action === 'save-list') {
    if (!Array.isArray(p.items) || p.items.length > 100) return json({ error: 'items must be a list of up to 100' }, 400)
    if (!p.items.length) { await env.CHECKLISTS.delete(listKey(b.station, b.list)); return json({ ok: true }) }
    const body = JSON.stringify(p.items)
    if (body.length > 40000) return json({ error: 'list too long' }, 400)
    for (const it of p.items) if (!it || !okId(it.id) || !String(it.text || '').trim()) return json({ error: 'every item needs an id and text' }, 400)
    await env.CHECKLISTS.put(listKey(b.station, b.list), body)
    return json({ ok: true })
  }

  return json({ error: 'unknown action' }, 400)
}
