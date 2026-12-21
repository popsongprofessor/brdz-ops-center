import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JS Pages Function
import { onRequestGet, onRequestPost } from '../../../functions/api/checklist.js'
import { AppRoutes } from '../../App'
import { cleanList, DEFAULT_LISTS, dueLabel, itemState, itemsFor, periodEnd, periodStart, sections, standing, summary, ticksOf, weekday } from './lists'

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
const post = (body: unknown) => new Request('https://x.test/api/checklist', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': '9' } })
const get = (q: string) => new Request(`https://x.test/api/checklist?${q}`)

describe('checklist logic', () => {
  it('knows the weekday and which tasks show on a day', () => {
    expect(weekday('2026-12-21')).toBe(1) // Monday
    const mon = itemsFor(DEFAULT_LISTS['ops-manager'], '2026-12-21').map((i) => i.id)
    const tue = itemsFor(DEFAULT_LISTS['ops-manager'], '2026-12-22').map((i) => i.id)
    expect(mon).toContain('m-vorr') // Monday 8 AM only
    expect(tue).not.toContain('m-vorr')
    expect(tue).toContain('m-shoutouts') // weekly tasks show every day of the week
    expect(mon).not.toContain('m-incident') // as needed: listed, never ticked
    expect(standing(DEFAULT_LISTS['ops-manager']).map((i) => i.id)).toContain('m-incident')
  })

  it('works out week, month and quarter periods', () => {
    expect(periodStart('2026-12-26', 'week')).toBe('2026-12-20') // Saturday -> its Sunday
    expect(periodStart('2026-12-20', 'week')).toBe('2026-12-20')
    expect(periodEnd('2026-12-21', 'week')).toBe('2026-12-26')
    expect(periodStart('2026-12-21', 'month')).toBe('2026-12-01')
    expect(periodEnd('2026-02-10', 'month')).toBe('2026-02-28')
    expect(periodStart('2026-12-21', 'quarter')).toBe('2026-10-01')
    expect(periodEnd('2026-11-02', 'quarter')).toBe('2026-12-31')
    expect(periodStart('2026-12-21', 'day')).toBe('2026-12-21')
  })

  it('marks late, due soon and done items', () => {
    const item = { id: 'a', section: 'Morning', text: 'x', due: '09:30' }
    const A = { by: 'A', at: 1 }
    expect(itemState(item, {}, '2026-12-21', '2026-12-21', 9 * 60 + 31)).toBe('late')
    expect(itemState(item, {}, '2026-12-21', '2026-12-21', 9 * 60 + 5)).toBe('soon')
    expect(itemState(item, {}, '2026-12-21', '2026-12-21', 8 * 60)).toBe('open')
    expect(itemState(item, { a: A }, '2026-12-21', '2026-12-21', 23 * 60)).toBe('done')
    expect(itemState(item, {}, '2026-12-20', '2026-12-21', 0)).toBe('late')
    expect(dueLabel('19:00')).toBe('7:00 PM')
    expect(dueLabel('')).toBe('Any time')
    const s = summary([item, { ...item, id: 'b' }], { '2026-12-21': { a: A } }, '2026-12-21', '2026-12-21', 10 * 60)
    expect(s).toEqual({ total: 2, complete: 1, late: 1 })
  })

  it('counts weekly tasks done several times', () => {
    const item = { id: 'm-shoutouts', section: 'T', text: 'Send a shoutout', every: 'week' as const, times: 3 }
    const A = { by: 'A', at: 1 }
    const done = { 'm-shoutouts': A, 'm-shoutouts.2': A }
    expect(ticksOf(item, done)).toHaveLength(2)
    expect(itemState(item, done, '2026-12-23', '2026-12-23', 23 * 60)).toBe('open') // week not over
    expect(itemState(item, done, '2026-12-21', '2026-12-27', 0)).toBe('late') // looking back after the week ended
    expect(itemState(item, { ...done, 'm-shoutouts.3': A }, '2026-12-23', '2026-12-23', 0)).toBe('done')
  })

  it('groups by section in time order and cleans edited lists', () => {
    const g = sections([{ id: 'a', section: 'E', text: 'x', due: '19:00' }, { id: 'b', section: 'E', text: 'y', due: '18:00' }, { id: 'c', section: 'M', text: 'z' }])
    expect(g.map((x) => x.name)).toEqual(['E', 'M'])
    expect(g[0]!.items.map((i) => i.id)).toEqual(['b', 'a'])
    const c = cleanList([
      { id: 'a', section: '', text: '  hi ', due: '7:05', link: 'http://evil', days: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'a', section: 'X', text: 'dup' },
      { id: 'z', section: 'X', text: '' },
      { id: 'w', section: 'X', text: 'weekly', every: 'week', times: 21, due: '09:00', days: [1] },
      { id: 'n', section: 'X', text: 'sometimes', every: 'asneeded', times: 4 },
    ])
    expect(c).toEqual([
      { id: 'a', section: 'Other', text: 'hi', due: '07:05' },
      { id: 'a-x', section: 'X', text: 'dup' },
      { id: 'w', section: 'X', text: 'weekly', every: 'week', times: 21 },
      { id: 'n', section: 'X', text: 'sometimes', every: 'asneeded' },
    ])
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
    expect((await onRequestPost({ request: post({ action: 'check', station: 'DII4', date: '2026-12-21', list: 'ops-manager', id: 'x', by: 'A' }), env })).status).toBe(400)
    expect((await onRequestPost({ request: post({ action: 'check', station: 'ALL', date: '2026-12-21', list: 'dispatcher', id: 'x', by: 'A' }), env })).status).toBe(400)
  })

  it('takes counted ticks (id.N)', async () => {
    const env = { CHECKLISTS: fakeKv() }
    await onRequestPost({ request: post({ action: 'check', station: 'ALL', date: '2026-12-21', list: 'ops-manager', id: 'm-shoutouts.2', by: 'Cliff' }), env })
    const body = await (await onRequestGet({ request: get('station=ALL&date=2026-12-21&list=ops-manager'), env })).json()
    expect(Object.keys(body.done)).toEqual(['m-shoutouts.2'])
  })

  it('returns every tick in a date range for reports', async () => {
    const env = { CHECKLISTS: fakeKv() }
    const tick = (date: string, id: string) => onRequestPost({ request: post({ action: 'check', station: 'ALL', date, list: 'ops-manager', id, by: 'Cliff' }), env })
    await tick('2026-12-21', 'm-shoutouts')
    await tick('2026-12-21', 'm-shoutouts.2')
    await tick('2026-12-23', 'm-uniform')
    await tick('2026-12-28', 'm-uniform')
    await onRequestPost({ request: post({ action: 'check', station: 'DII4', date: '2026-12-21', list: 'dispatcher', id: 'd-stamp', by: 'Sam' }), env })
    const body = await (await onRequestGet({ request: get('station=ALL&list=ops-manager&from=2026-12-21&to=2026-12-27'), env })).json()
    expect(body.entries.map((e: { period: string; id: string; n: number }) => `${e.period} ${e.id} ${e.n}`).sort()).toEqual(['2026-12-21 m-shoutouts 1', '2026-12-21 m-shoutouts 2', '2026-12-23 m-uniform 1'])
    expect(body.items).toBeNull()
    expect((await onRequestGet({ request: get('station=ALL&list=ops-manager&from=2026-12-27&to=2026-12-21'), env })).status).toBe(400)
  })

  it('only the owner PIN can change a list', async () => {
    const env = { CHECKLISTS: fakeKv(), OWNER_PIN: '4321' }
    const save = (pin: string) => new Request('https://x.test/api/checklist', { method: 'POST', body: JSON.stringify({ action: 'save-list', station: 'ALL', list: 'ops-manager', items: [{ id: 'a', section: 'D', text: 'x' }] }), headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': pin } })
    expect((await onRequestPost({ request: save(''), env })).status).toBe(403)
    expect((await onRequestPost({ request: save('1111'), env })).status).toBe(403)
    expect(env.CHECKLISTS.store.size).toBe(0)
    expect((await onRequestPost({ request: save('4321'), env })).status).toBe(200)
    expect((await onRequestPost({ request: save('4321'), env: { CHECKLISTS: fakeKv() } })).status).toBe(503) // no OWNER_PIN set
    const check = (pin: string) => new Request('https://x.test/api/checklist', { method: 'POST', body: JSON.stringify({ action: 'owner-check' }), headers: { 'X-Owner-Pin': pin } })
    expect((await (await onRequestPost({ request: check('4321'), env: { OWNER_PIN: '4321' } })).json()).owner).toBe(true)
  }, 10_000)

  it('saves and resets an edited list', async () => {
    const env = { CHECKLISTS: fakeKv(), OWNER_PIN: '9' }
    await onRequestPost({ request: post({ action: 'save-list', station: 'ALL', list: 'ops-manager', items: [{ id: 'a', section: 'Daily', text: 'Walk the lot' }] }), env })
    let body = await (await onRequestGet({ request: get('station=ALL&date=2026-12-21&list=ops-manager'), env })).json()
    expect(body.items).toEqual([{ id: 'a', section: 'Daily', text: 'Walk the lot' }])
    await onRequestPost({ request: post({ action: 'save-list', station: 'ALL', list: 'ops-manager', items: [] }), env })
    body = await (await onRequestGet({ request: get('station=ALL&date=2026-12-21&list=ops-manager'), env })).json()
    expect(body.items).toBeNull()
  })
})

describe('checklist page', () => {
  beforeEach(() => { localStorage.clear() })
  afterEach(() => vi.unstubAllGlobals())

  it('is its own category on the home page with four checklists', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })))
    const { unmount } = render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /Checklists/ })).toHaveAttribute('href', '/checklists')
    unmount()
    render(<MemoryRouter initialEntries={['/checklists']}><AppRoutes /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /Ops Manager Checklist/ })).toHaveAttribute('href', '/checklists/ops-manager')
    expect(screen.getByRole('link', { name: /^Dispatcher Checklist/ })).toHaveAttribute('href', '/checklists/dispatcher')
    expect(screen.getByRole('link', { name: /Performance Coordinator Checklist.*Soon/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /HR Manager Checklist.*Soon/ })).toBeInTheDocument()
  })

  it('moved off the Dispatch hub', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })))
    render(<MemoryRouter initialEntries={['/dispatch']}><AppRoutes /></MemoryRouter>)
    expect(screen.queryByRole('link', { name: /Checklist/ })).not.toBeInTheDocument()
  })

  it('saves on this device when shared storage is off, and needs a name to tick', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'off', setup: true }), { status: 503, headers: { 'Content-Type': 'application/json' } })))
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/checklists/dispatcher']}><AppRoutes /></MemoryRouter>)
    expect(await screen.findByText(/save on this device only/)).toBeInTheDocument()
    const box = screen.getByRole('checkbox', { name: /Stamp and print the route sheets/ })
    await user.click(box)
    expect(screen.getByText(/Type your name first/)).toBeInTheDocument()
    expect(box).not.toBeChecked()
    await user.type(screen.getByPlaceholderText('First and last'), 'Sam Lee')
    await user.click(box)
    await waitFor(() => expect(box).toBeChecked())
    expect(screen.getByText(/Sam Lee, /)).toBeInTheDocument()
    expect(Object.keys(localStorage).some((k) => k.startsWith('brdzChecklist:done:'))).toBe(true)
  })

  it('shows the Ops Manager list with both dispatcher lists', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (u: string) => { urls.push(u); return new Response(JSON.stringify({ done: {}, items: null }), { headers: { 'Content-Type': 'application/json' } }) }))
    render(<MemoryRouter initialEntries={['/checklists/ops-manager']}><AppRoutes /></MemoryRouter>)
    expect(await screen.findByText(/Check uniform compliance/)).toBeInTheDocument()
    expect(screen.getByText(/Weekly: 0 of 21 this week/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Log one: Send a shoutout/ })).toBeInTheDocument()
    expect(screen.getByText(/Respond to property and vehicle incidents/)).toBeInTheDocument()
    expect(await screen.findByText(/Dispatcher checklist · DII4 today/)).toBeInTheDocument()
    expect(await screen.findByText(/Dispatcher checklist · DII5 today/)).toBeInTheDocument()
    expect(urls.some((u) => u.includes('station=ALL') && u.includes('list=ops-manager'))).toBe(true)
    expect(screen.queryByText(/save on this device only/)).not.toBeInTheDocument()
    // Edit list asks for the owner PIN first
    await userEvent.setup().click(screen.getByRole('button', { name: 'Edit list' }))
    expect(screen.getByLabelText('Owner PIN')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save list' })).not.toBeInTheDocument()
  })
})
