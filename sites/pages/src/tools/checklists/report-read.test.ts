import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JS Pages Function
import { onRequest } from '../../../functions/_middleware.js'
// @ts-expect-error plain JS Pages Function
import { onRequestGet } from '../../../functions/api/checklist.js'

const RANGE = '/api/checklist?station=ALL&list=ops-manager&from=2026-12-20&to=2026-12-26'
const kv = {
  list: async () => ({
    keys: [{ name: 'done:ALL:2026-12-20:ops-manager:m-shoutouts.2', metadata: { by: 'Pat', at: 5 } }],
    list_complete: true,
  }),
  get: async () => null,
}
const env = { GATE_PIN: '1', REPORT_KEY: 'k', CHECKLISTS: kv }
const ask = (path: string, headers: Record<string, string> = {}, e: object = env, method = 'GET') => {
  const request = new Request('https://x.test' + path, { headers, method })
  return onRequest({ request, env: e, next: () => onRequestGet({ request, env: e }) }) as Promise<Response>
}

describe('weekly report read', () => {
  it('returns the week and the list in use with the right key', async () => {
    const r = await ask(RANGE, { 'X-Report-Key': 'k' })
    expect(r.status).toBe(200)
    const j = await r.json()
    expect(j.entries).toEqual([{ period: '2026-12-20', id: 'm-shoutouts', n: 2, by: 'Pat', at: 5 }])
    expect(j.items).toBeNull()
    expect(j.tasks.some((t: { id: string }) => t.id === 'm-shoutouts')).toBe(true)
  })
  it('keeps everything else behind the PIN', async () => {
    const key = { 'X-Report-Key': 'k' }
    expect((await ask(RANGE)).status).toBe(401)
    expect((await ask(RANGE, { 'X-Report-Key': 'no' })).status).toBe(401)
    expect((await ask(RANGE, key, { ...env, REPORT_KEY: '' })).status).toBe(401)
    expect((await ask(RANGE, { 'X-Report-Key': '' }, { ...env, REPORT_KEY: undefined })).status).toBe(401)
    expect((await ask('/', key)).status).toBe(401)
    expect((await ask(RANGE.replace('ops-manager', 'hr-manager'), key)).status).toBe(401)
    expect((await ask('/api/checklist?station=ALL&list=ops-manager&date=2026-12-21', key)).status).toBe(401)
    expect((await ask(RANGE, key, env, 'POST')).status).toBe(401)
  })
  it('lets the Mac mini read a dispatcher station: range and the submitted check, GET only', async () => {
    const key = { 'X-Report-Key': 'k' }
    const r = await ask('/api/checklist?station=DII5&list=dispatcher&from=2026-12-21&to=2026-12-21', key)
    expect(r.status).toBe(200)
    expect((await r.json()).tasks.some((t: { id: string }) => t.id === 'd-vto-offer')).toBe(true)
    const s = await ask('/api/checklist?station=DII4&list=dispatcher&date=2026-12-21&submitted=1', key)
    expect(s.status).toBe(200)
    expect(await s.json()).toEqual({ submitted: null })
    expect((await ask('/api/checklist?station=DII5&list=dispatcher&date=2026-12-21', key)).status).toBe(401)
    expect((await ask('/api/checklist?station=ALL&list=dispatcher&date=2026-12-21&submitted=1', key)).status).toBe(401)
    expect((await ask('/api/checklist?station=DII5&list=dispatcher&date=2026-12-21&submitted=1')).status).toBe(401)
    expect((await ask('/api/checklist?station=DII5&list=dispatcher&date=2026-12-21&submitted=1', key, env, 'POST')).status).toBe(401)
  })
})
