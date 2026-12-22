/**
 * Safety Downgrades (HR), shared storage (Clifford, 2026-12-22). Discipline records: every call needs the HR PIN on
 * top of the site PIN, except the Mac mini's feed, which can only add new hits and drivers.
 *
 * POST { action: 'login', who, pin }      checked by the BRDZ HR Tools web app (same PIN, same lockout) -> { token, who }
 * GET  with X-Hr-Token                    -> { who, records: [{ kind, id, rev, rec }] }   (rec null = removed)
 * GET  ?batch=<id> with X-Hr-Token        -> { batch }   (full message texts; left out of the list above)
 * POST { action: 'save', changes: [{ kind, id, rev, rec }] } with X-Hr-Token
 *      rev = the revision the change was made from, 0 for a new record. All or nothing; 409 when someone else got there first.
 * POST { action: 'feed', hits: [], drivers: [] } with X-Report-Key (Pages secret REPORT_KEY)
 *      New hits are added as 'new'. A hit that is already here is never changed. Hits of drivers who are inactive or not on
 *      the HR driver list are left out and only counted (Clifford, 2026-12-22) -> { added, seen, inactive, unknown }
 *
 * Storage: a D1 database bound as SAFETY. Tables are made on first use. safety_log keeps every version of every record.
 */
import { hitProblem } from '../../src/tools/safety/feed.ts'

const HR_URL = 'https://script.google.com/macros/s/AKfycbzjoLNOBGM5tiRp1xvzSoYh4blPQwnDGWFsE68QMEoVQ_RdlQUuPnamwOA0trKDLoxwxQ/exec'
const KINDS = new Set(['hit', 'driver', 'set', 'batch', 'owed', 'draft', 'settings'])
const SESSION_MS = 6 * 3600000, RECHECK_MS = 30 * 60000

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const okId = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v)
const cleanName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40)
async function sha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const TABLES = [
  'CREATE TABLE IF NOT EXISTS safety_rec (kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, json TEXT NOT NULL, created INTEGER NOT NULL, at INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY (kind, id))',
  'CREATE TABLE IF NOT EXISTS safety_log (n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS safety_session (token TEXT PRIMARY KEY, who TEXT NOT NULL, until INTEGER NOT NULL)',
]
const ready = new WeakSet()
async function db(env) {
  if (!ready.has(env.SAFETY)) { await env.SAFETY.batch(TABLES.map((t) => env.SAFETY.prepare(t))); ready.add(env.SAFETY) }
  return env.SAFETY
}

async function hr(env, body) {
  const r = await fetch(env.HR_URL || HR_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`HR sign-in is not answering (HTTP ${r.status}).`)
  return r.json()
}
async function remember(d, token, who, ms) {
  const now = Date.now()
  await d.batch([
    d.prepare('DELETE FROM safety_session WHERE until < ?').bind(now),
    d.prepare('INSERT INTO safety_session (token, who, until) VALUES (?, ?, ?) ON CONFLICT (token) DO UPDATE SET who = excluded.who, until = excluded.until').bind(await sha(token), who, now + ms),
  ])
}
/** Name behind an HR session, or null. A session opened in another HR tool is checked with the HR web app once per half hour. */
async function person(request, env, d) {
  const token = request.headers.get('X-Hr-Token') || ''
  if (!token || token.length > 200) return null
  const have = await d.prepare('SELECT who FROM safety_session WHERE token = ? AND until > ?').bind(await sha(token), Date.now()).first()
  if (have) return have.who
  const r = await hr(env, { action: 'termDrivers', token, station: 'DII4' })
  if (!r.ok) return null
  let who = ''
  try { who = cleanName(decodeURIComponent(request.headers.get('X-Hr-Who') || '')) } catch { /* bad encoding */ }
  await remember(d, token, who || 'HR', RECHECK_MS)
  return who || 'HR'
}

/** Statements that add or refresh drivers. What people set on the page (first route date) is kept. */
async function driverWork(d, drivers, who) {
  const now = Date.now(), have = new Map((await d.prepare("SELECT id, json FROM safety_rec WHERE kind = 'driver'").all()).results.map((r) => [r.id, JSON.parse(r.json)])), work = []
  for (const x of drivers) {
    const old = have.get(x.id), rec = { ...(old || {}), id: x.id, name: String(x.name).replace(/\s+/g, ' ').trim().slice(0, 80), station: x.station, ...(typeof x.active === 'boolean' ? { active: x.active } : {}) }
    if (!old) work.push(d.prepare('INSERT OR IGNORE INTO safety_rec (kind, id, rev, json, created, at, who) VALUES (?, ?, 1, ?, ?, ?, ?)').bind('driver', x.id, JSON.stringify(rec), now, now, who))
    else if (JSON.stringify(old) !== JSON.stringify(rec)) work.push(d.prepare("UPDATE safety_rec SET json = ?, rev = rev + 1, at = ?, who = ? WHERE kind = 'driver' AND id = ?").bind(JSON.stringify(rec), now, who, x.id))
  }
  return work
}
/** Driver list from the HR sheet (refreshed each morning from Cortex). Ids are Cortex transporter ids, the same ones the hits carry. */
async function syncDrivers(env, d, token) {
  const lists = await Promise.all(['DII4', 'DII5'].map((station) => hr(env, { action: 'termDrivers', token, station })))
  const drivers = lists.flatMap((r) => (r.ok ? r.drivers : [])).filter((x) => /^TID:[\w-]{1,76}$/.test(x.key) && cleanName(x.name) && /^DII[45]$/.test(x.station))
    .map((x) => ({ id: x.key.slice(4), name: x.name, station: x.station, active: !/inactive|offboard|terminated/i.test(x.status || '') }))
  const work = await driverWork(d, drivers, 'BRDZ Robot')
  if (work.length) await d.batch(work)
}

const noStore = () => json({ error: 'Safety storage is not switched on yet (D1 binding SAFETY).' }, 503)
const signIn = () => json({ error: 'Please enter the HR PIN.', auth: true }, 401)

export async function onRequestGet({ request, env }) {
  if (!env.SAFETY) return noStore()
  const d = await db(env), who = await person(request, env, d)
  if (!who) return signIn()
  const batch = new URL(request.url).searchParams.get('batch')
  if (batch) {
    const row = await d.prepare("SELECT json FROM safety_rec WHERE kind = 'batch' AND id = ?").bind(batch).first()
    return json({ batch: row ? JSON.parse(row.json) : null })
  }
  const { results } = await d.prepare('SELECT kind, id, rev, json FROM safety_rec ORDER BY created, id').all()
  return json({ who, records: results.map((r) => {
    const rec = JSON.parse(r.json)
    if (r.kind === 'batch' && rec) { delete rec.text; delete rec.trainerTexts }
    return { kind: r.kind, id: r.id, rev: r.rev, rec }
  }) })
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!env.SAFETY) return noStore()
  let p
  try { p = await request.json() } catch { return json({ error: 'body must be JSON' }, 400) }
  const d = await db(env), now = Date.now()

  if (p?.action === 'login') {
    const r = await hr(env, { action: 'login', who: cleanName(p.who), pin: String(p.pin || '') })
    if (!r.ok) return json({ error: r.message || r.error || 'Could not sign in.' }, 403)
    await remember(d, r.token, r.who, SESSION_MS)
    // The first sign-in waits for the driver list; later ones refresh it behind the scenes. Sign-in works even if it fails.
    const sync = syncDrivers(env, d, r.token).catch((e) => console.error('driver list:', e.message))
    if (waitUntil && (await d.prepare("SELECT 1 AS x FROM safety_rec WHERE kind = 'driver' LIMIT 1").first())) waitUntil(sync); else await sync
    return json({ token: r.token, who: r.who })
  }

  if (p?.action === 'feed') {
    if (!env.REPORT_KEY || (await sha(request.headers.get('X-Report-Key') || '')) !== (await sha(env.REPORT_KEY))) return json({ error: 'forbidden' }, 403)
    const hits = Array.isArray(p.hits) ? p.hits : [], drivers = Array.isArray(p.drivers) ? p.drivers : []
    if (hits.length > 500 || drivers.length > 1000) return json({ error: 'too many at once' }, 400)
    for (const h of hits) { const bad = hitProblem(h); if (bad) return json({ error: `hit refused: ${bad}` }, 400) }
    for (const x of drivers) if (!okId(x?.id) || !cleanName(x.name) || !/^DII[45]$/.test(x.station)) return json({ error: 'driver refused' }, 400)
    const who = 'BRDZ Robot', add = d.prepare('INSERT OR IGNORE INTO safety_rec (kind, id, rev, json, created, at, who) VALUES (?, ?, 1, ?, ?, ?, ?)')
    const list = new Map((await d.prepare("SELECT id, json FROM safety_rec WHERE kind = 'driver'").all()).results.map((r) => [r.id, JSON.parse(r.json)]))
    for (const x of drivers) list.set(x.id, x)
    const unknown = hits.filter((h) => !list.get(h.driverId)).length, keep = hits.filter((h) => list.get(h.driverId) && list.get(h.driverId).active !== false)
    const first = await driverWork(d, drivers, who), work = [...first, ...keep.map((h) => add.bind('hit', h.id, JSON.stringify({ ...h, status: 'new' }), now, now, who))]
    const done = work.length ? await d.batch(work) : []
    return json({ ok: true, added: done.slice(first.length).filter((r) => r.meta.changes > 0).length, seen: hits.length, inactive: hits.length - keep.length - unknown, unknown })
  }

  const who = await person(request, env, d)
  if (!who) return signIn()
  if (p?.action !== 'save') return json({ error: 'unknown action' }, 400)
  const changes = p.changes
  if (!Array.isArray(changes) || !changes.length || changes.length > 400) return json({ error: 'changes must be a list of 1 to 400' }, 400)
  const work = []
  for (const c of changes) {
    if (!KINDS.has(c?.kind) || !okId(c.id) || !Number.isInteger(c.rev) || c.rev < 0) return json({ error: 'bad change' }, 400)
    if (c.rec !== null && (typeof c.rec !== 'object' || Array.isArray(c.rec))) return json({ error: 'bad record' }, 400)
    const text = JSON.stringify(c.rec)
    if (text.length > 40000) return json({ error: 'record too long' }, 400)
    // Both fail (and roll the whole batch back) when the record is not at the revision the page had.
    if (c.rev === 0) work.push(d.prepare('INSERT INTO safety_rec (kind, id, rev, json, created, at, who) VALUES (?, ?, 1, ?, ?, ?, ?)').bind(c.kind, c.id, text, now, now, who))
    else work.push(d.prepare('UPDATE safety_rec SET rev = CASE WHEN rev = ? THEN rev + 1 ELSE NULL END, json = ?, at = ?, who = ? WHERE kind = ? AND id = ?').bind(c.rev, text, now, who, c.kind, c.id))
    if (c.kind !== 'draft') work.push(d.prepare('INSERT INTO safety_log (at, who, kind, id, json) VALUES (?, ?, ?, ?, ?)').bind(now, who, c.kind, c.id, text))
  }
  try { await d.batch(work) } catch (e) {
    if (/constraint/i.test(String(e?.message))) return json({ error: 'Someone else changed this at the same time.', conflict: true }, 409)
    throw e
  }
  return json({ ok: true })
}
