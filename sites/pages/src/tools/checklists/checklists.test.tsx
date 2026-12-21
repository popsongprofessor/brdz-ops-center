import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JS Pages Function
import { onRequestGet, onRequestPost } from '../../../functions/api/checklist.js'
import { AppRoutes } from '../../App'
import { cleanList, DEFAULT_LISTS, dueLabel, itemState, itemsFor, sections, summary, weekday } from './lists'

function fakeKv() {
  const store = new Map<string, { value: string; metadata?: unknown }>()
  return {
    store,
    async get(k: string, type?: string) { const v = store.get(k); return v ? (type === 'json' ? JSON.parse(v.value) : v.value) : null },
    async put(k: string, value: string, opts?: { metadata?: unknown }) { store.set(k, { value, metadata: opts?.metadata }) },
    async delete(k: string) { store.delete(k) },
    async list({ prefix }: { prefix: string }) {
      return { keys: [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true }
    },
  }
}
const post = (body: unknown) => new Request('https://x.test/api/checklist', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
const get = (q: string) => new Request(`https://x.test/api/checklist?${q}`)

describe('checklist logic', () => {
  it('knows the weekday and filters weekly items', () => {
    expect(weekday('2026-12-21')).toBe(1) // Monday
    const mon = itemsFor(DEFAULT_LISTS.manager, '2026-12-21').map((i) => i.id)
    const tue = itemsFor(DEFAULT_LISTS.manager, '2026-12-22').map((i) => i.id)
    expect(mon).toContain('m-offers')
    expect(mon).not.toContain('m-writeups')
    expect(tue).toContain('m-writeups')
  })

  it('marks late, due soon and done items', () => {
    const item = { id: 'a', section: 'Morning', text: 'x', due: '09:30' }
    expect(itemState(item, undefined, '2026-12-21', '2026-12-21', 9 * 60 + 31)).toBe('late')
    expect(itemState(item, undefined, '2026-12-21', '2026-12-21', 9 * 60 + 5)).toBe('soon')
    expect(itemState(item, undefined, '2026-12-21', '2026-12-21', 8 * 60)).toBe('open')
    expect(itemState(item, { by: 'A', at: 1 }, '2026-12-21', '2026-12-21', 23 * 60)).toBe('done')
    expect(itemState(item, undefined, '2026-12-20', '2026-12-21', 0)).toBe('late')
    expect(dueLabel('19:00')).toBe('7:00 PM')
    expect(dueLabel('')).toBe('Any time')
    const s = summary([item, { ...item, id: 'b' }], { a: { by: 'A', at: 1 } }, '2026-12-21', '2026-12-21', 10 * 60)
    expect(s).toEqual({ total: 2, complete: 1, late: 1 })
  })

  it('groups by section in time order and cleans edited lists', () => {
    const g = sections([{ id: 'a', section: 'E', text: 'x', due: '19:00' }, { id: 'b', section: 'E', text: 'y', due: '18:00' }, { id: 'c', section: 'M', text: 'z' }])
    expect(g.map((x) => x.name)).toEqual(['E', 'M'])
    expect(g[0]!.items.map((i) => i.id)).toEqual(['b', 'a'])
    const c = cleanList([{ id: 'a', section: '', text: '  hi ', due: '7:05', link: 'http://evil', days: [0, 1, 2, 3, 4, 5, 6] }, { id: 'a', section: 'X', text: 'dup' }, { id: 'z', section: 'X', text: '' }])
    expect(c).toEqual([{ id: 'a', section: 'Other', text: 'hi', due: '07:05' }, { id: 'a-x', section: 'X', text: 'dup' }])
  })

  it('every starting item has a unique id', () => {
    for (const list of Object.values(DEFAULT_LISTS)) expect(new Set(list.map((i) => i.id)).size).toBe(list.length)
  })
})

describe('checklist function', () => {
  it('says when storage is not switched on', async () => {
    const res = await onRequestGet({ request: get('station=DII4&date=2026-12-21&list=dispatcher'), env: {} })
    expect(res.status).toBe(503)
    expect((await res.json()).setup).toBe(true)
  })

  it('checks, lists and unchecks items per station, day and list', async () => {
    const env = { CHECKLISTS: fakeKv() }
    expect((await onRequestPost({ request: post({ action: 'check', station: 'DII4', date: '2026-12-21', list: 'dispatcher', id: 'd-stamp', by: 'Sam' }), env })).status).toBe(200)
    await onRequestPost({ request: post({ action: 'check', station: 'DII5', date: '2026-12-21', list: 'dispatcher', id: 'd-stamp', by: 'Ann' }), env })
    let body = await (await onRequestGet({ request: get('station=DII4&date=2026-12-21&list=dispatcher'), env })).json()
    expect(Object.keys(body.done)).toEqual(['d-stamp'])
    expect(body.done['d-stamp'].by).toBe('Sam')
    expect(body.items).toBeNull()
    await onRequestPost({ request: post({ action: 'uncheck', station: 'DII4', date: '2026-12-21', list: 'dispatcher', id: 'd-stamp' }), env })
    body = await (await onRequestGet({ request: get('station=DII4&date=2026-12-21&list=dispatcher'), env })).json()
    expect(body.done).toEqual({})
  })

  it('refuses a tick without a name and bad input', async () => {
    const env = { CHECKLISTS: fakeKv() }
    expect((await onRequestPost({ request: post({ action: 'check', station: 'DII4', date: '2026-12-21', list: 'dispatcher', id: 'x', by: ' ' }), env })).status).toBe(400)
    expect((await onRequestPost({ request: post({ action: 'check', station: 'DII9', date: '2026-12-21', list: 'dispatcher', id: 'x', by: 'A' }), env })).status).toBe(400)
    expect((await onRequestPost({ request: post({ action: 'check', station: 'DII4', date: '2026-12-21', list: 'boss', id: 'x', by: 'A' }), env })).status).toBe(400)
  })

  it('saves and resets an edited list', async () => {
    const env = { CHECKLISTS: fakeKv() }
    await onRequestPost({ request: post({ action: 'save-list', station: 'DII5', list: 'manager', items: [{ id: 'a', section: 'Daily', text: 'Walk the lot' }] }), env })
    let body = await (await onRequestGet({ request: get('station=DII5&date=2026-12-21&list=manager'), env })).json()
    expect(body.items).toEqual([{ id: 'a', section: 'Daily', text: 'Walk the lot' }])
    await onRequestPost({ request: post({ action: 'save-list', station: 'DII5', list: 'manager', items: [] }), env })
    body = await (await onRequestGet({ request: get('station=DII5&date=2026-12-21&list=manager'), env })).json()
    expect(body.items).toBeNull()
  })
})

describe('checklist page', () => {
  beforeEach(() => { localStorage.clear() })
  afterEach(() => vi.unstubAllGlobals())

  it('is on the Dispatch hub', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })))
    render(<MemoryRouter initialEntries={['/dispatch']}><AppRoutes /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /Daily Checklists/ })).toHaveAttribute('href', '/dispatch/checklists')
  })

  it('saves on this device when shared storage is off, and needs a name to tick', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'off', setup: true }), { status: 503, headers: { 'Content-Type': 'application/json' } })))
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/dispatch/checklists']}><AppRoutes /></MemoryRouter>)
    expect(await screen.findByText(/save on this device only/)).toBeInTheDocument()
    const box = screen.getByRole('checkbox', { name: /Stamp and print the route sheets/ })
    await user.click(box)
    expect(screen.getByText(/Type your name first/)).toBeInTheDocument()
    expect(box).not.toBeChecked()
    await user.type(screen.getByPlaceholderText('First and last'), 'Sam Lee')
    await user.click(box)
    await waitFor(() => expect(box).toBeChecked())
    expect(screen.getByText(/Sam Lee at/)).toBeInTheDocument()
    expect(Object.keys(localStorage).some((k) => k.startsWith('brdzChecklist:done:'))).toBe(true)
  })

  it('shows the Manager list with the dispatcher progress', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ done: {}, items: null }), { headers: { 'Content-Type': 'application/json' } })))
    render(<MemoryRouter initialEntries={['/dispatch/checklists?list=manager']}><AppRoutes /></MemoryRouter>)
    expect(await screen.findByText(/Review HR Flags from Discord/)).toBeInTheDocument()
    expect(await screen.findByText(/Dispatcher checklist · /)).toBeInTheDocument()
    expect(screen.queryByText(/save on this device only/)).not.toBeInTheDocument()
  })
})
