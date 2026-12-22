// @ts-expect-error no Node types in this project
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JS Pages Function
import { onRequest } from '../../../functions/_middleware.js'
// @ts-expect-error plain JS Pages Function
import { onRequestGet, onRequestPost } from '../../../functions/api/safety.js'
import { changesBetween, fromRows } from './store'

/** Cloudflare D1's small surface over an in-memory SQLite. batch() is one transaction, as in D1. */
function d1() {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
  const db = new DatabaseSync(':memory:')
  const prepare = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => prepare(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  })
  return { prepare, batch: async (list: { run: () => unknown }[]) => { db.exec('BEGIN'); try { const out = list.map((s) => s.run()); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e } } }
}

let env: Record<string, unknown>
const cookie = async () => `brdz_gate=${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('brdz-gate::1')))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
async function call(method: string, body?: unknown, headers: Record<string, string> = {}, inside = true, query = '') {
  const request = new Request(`https://x.test/api/safety${query}`, { method, headers: { ...(inside ? { Cookie: await cookie() } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const r = (await onRequest({ request, env, next: () => (method === 'GET' ? onRequestGet : onRequestPost)({ request, env }) })) as Response
  return { status: r.status, body: (r.headers.get('Content-Type') || '').includes('json') ? await r.json() : null }
}
const T = { 'X-Hr-Token': 'good' }, K = { 'X-Report-Key': 'k' }
const hit = { id: 'e1', station: 'DII5', driverId: 'A1', type: 'phone', date: '2026-12-20', time: '13:00' }

beforeEach(() => {
  env = { GATE_PIN: '1', REPORT_KEY: 'k', SAFETY: d1() }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
    const p = JSON.parse(init.body)
    if (p.action === 'login') return Response.json(p.pin === '9' ? { ok: true, token: 'good', who: p.who } : { ok: false, error: 'Wrong PIN' })
    if (p.token !== 'good') return Response.json({ ok: false, error: 'auth' })
    return Response.json({ ok: true, drivers: p.station === 'DII5' ? [{ name: 'Al Pine', station: 'DII5', status: 'Active', key: 'TID:A1' }, { name: 'No Id', station: 'DII5', status: 'Active', key: 'DII5|no id' }] : [] })
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('safety storage', () => {
  it('needs the HR PIN for reading and saving', async () => {
    expect((await call('GET')).status).toBe(401)
    expect((await call('GET', undefined, { 'X-Hr-Token': 'bad' })).status).toBe(401)
    expect((await call('POST', { action: 'save', changes: [{ kind: 'hit', id: 'x', rev: 0, rec: {} }] })).status).toBe(401)
    expect((await call('POST', { action: 'login', who: 'Pat', pin: '1' })).status).toBe(403)
  })
  it('signs in, brings the driver list and keeps the name', async () => {
    expect((await call('POST', { action: 'login', who: 'Pat', pin: '9' })).body).toEqual({ token: 'good', who: 'Pat' })
    const r = await call('GET', undefined, T)
    expect(r.body.who).toBe('Pat')
    expect(r.body.records.map((x: { id: string }) => x.id)).toEqual(['A1'])
  })
  it('accepts a session opened in another HR tool', async () => expect((await call('GET', undefined, { ...T, 'X-Hr-Who': 'Sam' })).body.who).toBe('Sam'))
  it('saves all or nothing and refuses a stale change', async () => {
    const save = (changes: unknown[]) => call('POST', { action: 'save', changes }, T)
    expect((await save([{ kind: 'hit', id: 'x', rev: 0, rec: { id: 'x', status: 'new' } }])).status).toBe(200)
    expect((await save([{ kind: 'hit', id: 'x', rev: 1, rec: { id: 'x', status: 'todo' } }])).status).toBe(200)
    const late = await save([{ kind: 'hit', id: 'y', rev: 0, rec: { id: 'y' } }, { kind: 'hit', id: 'x', rev: 1, rec: { id: 'x', status: 'disputed' } }])
    expect([late.status, late.body.conflict]).toEqual([409, true])
    const { records } = (await call('GET', undefined, T)).body
    expect(records).toEqual([{ kind: 'hit', id: 'x', rev: 2, rec: { id: 'x', status: 'todo' } }])
  })
  it('leaves message texts out of the list and serves them one at a time', async () => {
    await call('POST', { action: 'save', changes: [{ kind: 'batch', id: 'b', rev: 0, rec: { id: 'b', text: 'Hey', trainerTexts: [] } }] }, T)
    expect((await call('GET', undefined, T)).body.records[0].rec).toEqual({ id: 'b' })
    expect((await call('GET', undefined, T, true, '?batch=b')).body.batch.text).toBe('Hey')
  })
  it('lets the Mac mini add hits, once, and nothing else', async () => {
    const feed = { action: 'feed', hits: [hit], drivers: [{ id: 'A1', name: 'Al Pine', station: 'DII5' }] }
    expect((await call('POST', feed, K, false)).body).toEqual({ ok: true, added: 1, seen: 1, inactive: 0, unknown: 0 })
    await call('POST', { action: 'save', changes: [{ kind: 'hit', id: 'e1', rev: 1, rec: { ...hit, status: 'todo' } }] }, T)
    expect((await call('POST', feed, K, false)).body.added).toBe(0)
    expect((await call('GET', undefined, T)).body.records.find((r: { id: string }) => r.id === 'e1').rec.status).toBe('todo')
    expect((await call('POST', { ...feed, hits: [{ ...hit, status: 'archived' }] }, K, false)).status).toBe(400)
    expect((await call('POST', feed, { 'X-Report-Key': 'no' }, false)).status).toBe(401)
    expect((await call('POST', feed)).status).toBe(403)
    expect((await call('POST', { action: 'save', changes: [] }, K, false)).status).toBe(401)
    expect((await call('GET', undefined, K, false)).status).toBe(401)
  })
  it('leaves out drivers who are inactive or not on the list', async () => {
    const drivers = [{ id: 'A1', name: 'Al Pine', station: 'DII5', active: true }, { id: 'Z9', name: 'Gone Now', station: 'DII5', active: false }]
    const hits = [hit, { ...hit, id: 'e2', driverId: 'Z9' }, { ...hit, id: 'e3', driverId: 'Q7' }]
    expect((await call('POST', { action: 'feed', hits, drivers }, K, false)).body).toEqual({ ok: true, added: 1, seen: 3, inactive: 1, unknown: 1 })
    expect((await call('GET', undefined, T)).body.records.filter((r: { kind: string }) => r.kind === 'hit').map((r: { id: string }) => r.id)).toEqual(['e1'])
  })
  it('says so when the database is not connected', async () => { env.SAFETY = undefined; expect((await call('GET', undefined, T)).status).toBe(503) })
})

describe('page changes', () => {
  it('sends only the records that changed', () => {
    const a = fromRows([{ kind: 'driver', id: 'A1', rev: 1, rec: { id: 'A1' } }, { kind: 'hit', id: 'e1', rev: 1, rec: { ...hit, status: 'new' } }, { kind: 'draft', id: 'A1', rev: 1, rec: { defer: true } }])
    const b = { ...a, hits: [{ ...a.hits[0], status: 'todo' as const }], drafts: {} }
    expect(changesBetween(a, a)).toEqual([])
    expect(changesBetween(a, b)).toEqual([{ kind: 'hit', id: 'e1', rec: { ...hit, status: 'todo' } }, { kind: 'draft', id: 'A1', rec: null }])
  })
})
