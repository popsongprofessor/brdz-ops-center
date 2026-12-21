/**
 * Checklists category (Clifford, 2026-12-21): Dispatcher (per station), Ops Manager, Performance
 * Coordinator, HR Manager (station=ALL). Shared check-offs and lists.
 *
 * GET  /api/checklist?station=DII4&date=2026-12-21&list=dispatcher
 *      -> { done: { [itemId]: { by, at, note } }, items: [...] | null }   (items null = use the starting list)
 * GET  /api/checklist?station=ALL&list=ops-manager&from=2026-12-14&to=2026-12-20       (range, for reports)
 *      -> { entries: [{ period, id, n, by, at, saved?, note? }], items: [...] | null, tasks: [...] }
 *      tasks = the list in use: the edited one, else the starting list.
 *      period = the date the tick is saved under: the day for daily tasks, else the first day of its
 *      week (Sunday; weeks run Sun-Sat like Amazon's scorecard) / month / quarter. Counted tasks have one entry per log (n = 1, 2, ...).
 *      Entries whose period is between from and to (inclusive) are returned; use a Sunday as from.
 * POST /api/checklist  JSON
 *      (check-offs are permanent: at = server time; 'note' changes only the write-up; 'uncheck' needs the owner PIN)
 *      { action: 'check',   station, date, list, id, by, note?, missed? }  (missed: true = Not completed; note = the reason, required; a later real tick replaces it)
 *      { action: 'note',    station, date, list, id, note }       (change the write-up only)
 *      { action: 'uncheck', station, date, list, id }             (owner PIN)
 *      { action: 'save-list', station, list, items }      (items [] = back to the starting list)
 *
 *      { action: 'add-task', station, list, item }   (owner; item: text, section, every, due, dueDate, ...)
 *      { action: 'remove-task', station, list, id }  (owner)
 *      GET results also carry added: [...] (the owner's added tasks); the range read's tasks include them.
 *      { action: 'submit', station, date, list: 'dispatcher', by, note? }  (end of day; first one wins)
 *      GET ...&date=D&submitted=1 -> { submitted: { by, at, note? } | null }  (one KV get)
 *      { action: 'owner-check' }                        (is the X-Owner-Pin header right?)
 *
 * Runs behind the site PIN (functions/_middleware.js). Only the owner may change a list (Clifford,
 * 2026-12-21): save-list needs header X-Owner-Pin equal to the Pages secret OWNER_PIN, a separate
 * owner PIN other tools can reuse.
 * Storage: a Workers KV namespace bound to this Pages project as CHECKLISTS.
 * Each check-off is its own key, so two people ticking at once never overwrite each other.
 * Check-offs are kept 400 days.
 */

import { cleanList, makePatch, resolveList, tickablePeriods, tzFor } from '../../src/tools/checklists/lists.ts'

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
const okId = (id) => /^[\w-]{1,40}(\.\d{1,3})?$/.test(String(id || ''))   // "id" or "id.N" (Nth tick of a counted task)
const doneKey = (s, d, l, id) => `done:${s}:${d}:${l}:${id || ''}`
const listKey = (s, l) => `list:${s}:${l}`
// End-of-day submit (Dispatcher): one per station and day; the first one wins. The Mac mini sends the report.
const SUBMIT_LISTS = new Set(['dispatcher'])
const submitKey = (s, d, l) => `submit:${s}:${d}:${l}`
// Tasks the owner added with "Add task" (mostly one-time tasks). Kept apart from the list so changes to the
// starting list in code still show (Clifford, 2026-12-21).
const addedKey = (s, l) => `added:${s}:${l}`
// The owner's edits are stored as changes against the list in code; items = that list with them applied, or null.
async function readList(env, b) {
  const v = await env.CHECKLISTS.get(listKey(b.station, b.list), 'json')
  return v && (!Array.isArray(v) || v.length) ? resolveList(b.list, v, b.station) : null
}
async function readAdded(env, b) {
  const v = await env.CHECKLISTS.get(addedKey(b.station, b.list), 'json')
  return Array.isArray(v) ? v : []
}

export async function onRequestGet({ request, env }) {
  if (!env.CHECKLISTS) return noStore()
  const q = Object.fromEntries(new URL(request.url).searchParams)
  const b = base(q)
  if (b.error) return json({ error: b.error }, 400)
  if (q.from || q.to) {
    if (!okDate(q.from) || !okDate(q.to) || q.from > q.to) return json({ error: 'from and to must be YYYY-MM-DD, from <= to' }, 400)
    const entries = []
    let cur
    do {
      const page = await env.CHECKLISTS.list({ prefix: `done:${b.station}:`, cursor: cur })
      for (const k of page.keys) {
        const [, , period, list, key] = k.name.split(':')
        if (list !== b.list || period < q.from || period > q.to) continue
        const rec = k.metadata && typeof k.metadata === 'object' && !k.metadata.more ? k.metadata : await env.CHECKLISTS.get(k.name, 'json')
        if (!rec) continue
        const dot = key.lastIndexOf('.')
        const id = dot > 0 ? key.slice(0, dot) : key
        const n = dot > 0 ? Number(key.slice(dot + 1)) : 1
        entries.push({ period, id, n, by: rec.by, at: rec.at, ...(rec.saved ? { saved: rec.saved } : {}), ...(rec.missed ? { missed: true } : {}), ...(rec.note ? { note: rec.note } : {}) })
      }
      cur = page.list_complete ? undefined : page.cursor
    } while (cur)
    entries.sort((x, y) => x.at - y.at)
    const edited = await readList(env, b)
    const added = await readAdded(env, b)
    return json({ entries, items: edited, added, tasks: [...(edited || resolveList(b.list, null, b.station)), ...added] })
  }
  if (!okDate(q.date)) return json({ error: 'date must be YYYY-MM-DD' }, 400)
  const submitted = SUBMIT_LISTS.has(b.list) ? (await env.CHECKLISTS.get(submitKey(b.station, q.date, b.list), 'json')) || null : null
  if (q.submitted === '1') return json({ submitted })   // cheap check: one KV get, no list call
  const done = {}
  let cursor
  do {
    const page = await env.CHECKLISTS.list({ prefix: doneKey(b.station, q.date, b.list), cursor })
    for (const k of page.keys) {
      const id = k.name.slice(k.name.lastIndexOf(':') + 1)
      if (k.metadata && typeof k.metadata === 'object' && !k.metadata.more) done[id] = k.metadata
      else { const v = await env.CHECKLISTS.get(k.name, 'json'); if (v) done[id] = v }
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return json({ done, items: await readList(env, b), added: await readAdded(env, b), ...(SUBMIT_LISTS.has(b.list) ? { submitted } : {}) })
}

async function sha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** null = ok, else an error Response. Compares hashes so the check takes the same time for any PIN. */
export async function ownerCheck(request, env) {
  if (!env.OWNER_PIN) return json({ error: 'The owner PIN is not set up yet (Pages secret OWNER_PIN).', owner: false }, 503)
  const given = request.headers.get('X-Owner-Pin') || ''
  if (given && (await sha(given)) === (await sha(String(env.OWNER_PIN)))) return null
  await new Promise((r) => setTimeout(r, 800))
  return json({ error: 'Wrong owner PIN.', owner: false }, 403)
}

export async function onRequestPost({ request, env }) {
  let p
  try { p = await request.json() } catch { return json({ error: 'body must be JSON' }, 400) }
  if (p && p.action === 'owner-check') return (await ownerCheck(request, env)) || json({ ok: true, owner: true })
  if (!env.CHECKLISTS) return noStore()
  const b = base(p || {})
  if (b.error) return json({ error: b.error }, 400)

  if (p.action === 'check' || p.action === 'uncheck' || p.action === 'note') {
    if (!okDate(p.date)) return json({ error: 'date must be YYYY-MM-DD' }, 400)
    if (!okId(p.id)) return json({ error: 'bad item id' }, 400)
    const key = doneKey(b.station, p.date, b.list, p.id)
    const have = await env.CHECKLISTS.get(key, 'json')
    const note = String(p.note || '').trim().slice(0, 600)
    const put = async (rec) => {
      // KV metadata holds at most 1024 bytes: a long write-up stays in the value only (more: true).
      const meta = new TextEncoder().encode(JSON.stringify(rec)).length <= 1000 ? rec : { by: rec.by, at: rec.at, saved: rec.saved, ...(rec.missed ? { missed: true } : {}), more: true }
      await env.CHECKLISTS.put(key, JSON.stringify(rec), { metadata: meta, expirationTtl: KEEP_S })
    }
    // Check-offs are permanent (Clifford, 2026-12-21). Undo: owner PIN only.
    if (p.action === 'uncheck') {
      const denied = await ownerCheck(request, env)
      if (denied) return denied
      await env.CHECKLISTS.delete(key)
      return json({ ok: true })
    }
    // Only the write-up of a saved tick can change; who and when stay as saved.
    if (p.action === 'note') {
      if (!have) return json({ error: 'not ticked' }, 404)
      if (have.missed && !note) return json({ error: 'Say why it was not completed.' }, 400)
      const { note: _old, more: _more, ...keep } = have
      const rec = { ...keep, ...(note ? { note } : {}) }
      await put(rec)
      return json({ ok: true, done: rec })
    }
    // A "Not completed" mark can still be replaced by a real tick later (its time = when it was done).
    if (have && !(have.missed && p.missed !== true)) return json({ error: 'Already ticked. Only the write-up can be changed.', done: have }, 409)
    const by = String(p.by || '').trim().slice(0, 40)
    if (!by) return json({ error: 'say who did it' }, 400)
    // The tick goes on today's page only (or yesterday's until 4 AM), under the period the task files it in.
    const base = String(p.id).replace(/\.\d+$/, '')
    const tasks = [...((await readList(env, b)) || resolveList(b.list, null, b.station)), ...(await readAdded(env, b))]
    const item = tasks.find((t) => t.id === base)
    if (!item) return json({ error: 'unknown task' }, 400)
    const now = Date.now()
    if (!tickablePeriods(item, now, tzFor(b.station)).includes(p.date)) return json({ error: 'Ticks can only be made for today, at the time the job is done.' }, 400)
    // at = saved = when the tick reached the server. A time typed on the page is ignored.
    // Not completed: same permanence; the reason is required.
    const missed = p.missed === true
    if (missed && !note) return json({ error: 'Say why it was not completed.' }, 400)
    const rec = { by, at: now, saved: now, ...(missed ? { missed: true } : {}), ...(note ? { note } : {}) }
    await put(rec)
    return json({ ok: true, done: rec })
  }

  if (p.action === 'add-task' || p.action === 'remove-task') {
    const denied = await ownerCheck(request, env)
    if (denied) return denied
    const added = await readAdded(env, b)
    let next
    if (p.action === 'remove-task') {
      next = added.filter((it) => it.id !== String(p.id || ''))
    } else {
      const raw = { ...(p.item || {}), id: `a-${Date.now().toString(36)}` }
      const [item] = cleanList([raw])
      if (!item) return json({ error: 'the task needs text (and a due date if it is one time)' }, 400)
      if (added.length >= 200) return json({ error: 'too many added tasks; delete some first' }, 400)
      next = [...added, item]
    }
    await env.CHECKLISTS.put(addedKey(b.station, b.list), JSON.stringify(next))
    return json({ ok: true, added: next })
  }

  if (p.action === 'submit') {
    if (!SUBMIT_LISTS.has(b.list)) return json({ error: 'this list has no end-of-day submit' }, 400)
    if (!okDate(p.date)) return json({ error: 'date must be YYYY-MM-DD' }, 400)
    const by = String(p.by || '').trim().slice(0, 40)
    if (!by) return json({ error: 'say who is submitting' }, 400)
    const key = submitKey(b.station, p.date, b.list)
    const have = await env.CHECKLISTS.get(key, 'json')
    if (have) return json({ ok: true, already: true, submitted: have })
    const note = String(p.note || '').trim().slice(0, 600)
    const rec = { by, at: Date.now(), ...(note ? { note } : {}) }
    await env.CHECKLISTS.put(key, JSON.stringify(rec), { expirationTtl: KEEP_S })
    return json({ ok: true, submitted: rec })
  }

  if (p.action === 'save-list') {
    const denied = await ownerCheck(request, env)
    if (denied) return denied
    if (!Array.isArray(p.items) || p.items.length > 100) return json({ error: 'items must be a list of up to 100' }, 400)
    if (!p.items.length) { await env.CHECKLISTS.delete(listKey(b.station, b.list)); return json({ ok: true }) }
    for (const it of p.items) if (!it || !okId(it.id) || !String(it.text || '').trim()) return json({ error: 'every item needs an id and text' }, 400)
    const body = JSON.stringify(makePatch(b.list, p.items, b.station))
    if (body.length > 40000) return json({ error: 'list too long' }, 400)
    await env.CHECKLISTS.put(listKey(b.station, b.list), body)
    return json({ ok: true })
  }

  return json({ error: 'unknown action' }, 400)
}
