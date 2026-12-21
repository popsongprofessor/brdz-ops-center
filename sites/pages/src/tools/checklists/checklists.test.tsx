import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JS Pages Function
import { onRequestGet, onRequestPost } from '../../../functions/api/checklist.js'
import { AppRoutes } from '../../App'
import { cleanList, CODE_LISTS, defaultList, DEFAULT_LISTS, makePatch, resolveList, dueDate, dueLabel, itemState, itemsFor, periodEnd, periodOf, periodStart, sections, standing, summary, ticksOf, weekday } from './lists'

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
    expect(mon).not.toContain('m-incident') // ongoing: listed, never ticked
    expect(mon).not.toContain('m-uniform')
    expect(standing(DEFAULT_LISTS['ops-manager']).map((i) => i.id)).toContain('m-incident')
  })

  it('Ops Manager: daily tasks Sunday to Thursday, Sunday 3 PM weekend catch-ups, split metrics', () => {
    const list = DEFAULT_LISTS['ops-manager']
    const ids = (iso: string) => itemsFor(list, iso).map((i) => i.id)
    for (const id of ['m-dcdpmo', 'm-dsb', 'm-safety', 'm-otd']) expect(ids('2026-12-21')).toContain(id)
    expect(list.map((i) => i.id)).not.toContain('m-rts')
    expect(list.map((i) => i.id)).not.toContain('m-rts-cu')
    expect(list.map((i) => i.id)).not.toContain('m-efficiency-cu')
    const eff = list.find((i) => i.id === 'm-efficiency')!
    expect(eff).toMatchObject({ every: 'week', dueDow: 3, due: '22:00' })
    expect(dueDate(eff, '2026-12-21')).toBe('2026-12-23') // Wednesday
    expect(itemState(eff, {}, '2026-12-23', '2026-12-23', 21 * 60)).toBe('soon')
    expect(itemState(eff, {}, '2026-12-23', '2026-12-23', 22 * 60 + 1)).toBe('late')
    expect(itemState(eff, {}, '2026-12-24', '2026-12-24', 60)).toBe('late')
    expect(ids('2026-12-24')).toContain('m-weekend-dispatch') // Thursday only
    const cap = list.find((i) => i.id === 'm-capacity-future')!
    expect(dueDate(cap, '2026-12-24')).toBe('2026-12-20') // Sunday that starts the week
    expect(itemState(cap, {}, '2026-12-20', '2026-12-20', 17 * 60 + 1)).toBe('late')
    expect(ids('2026-12-22')).toContain('m-capacity-7day') // Tuesday
    expect(ids('2026-12-24')).toContain('m-capacity-7day') // Thursday
    expect(ids('2026-12-23')).not.toContain('m-capacity-7day')
    expect(itemsFor(list, '2026-12-27').map((i) => i.id)).not.toContain('m-capacity-7day-cu')
    expect(ids('2026-12-23')).not.toContain('m-weekend-dispatch')
    expect(itemsFor(list, '2026-12-27').map((i) => i.id)).not.toContain('m-weekend-dispatch-cu')
    expect(cleanList([eff])[0]).toMatchObject({ every: 'week', dueDow: 3, due: '22:00' })
    expect(ids('2026-12-21')).not.toContain('m-scorecard')
    expect(ids('2026-12-25')).not.toContain('m-dcdpmo') // Friday
    expect(ids('2026-12-26')).not.toContain('m-coaching') // Saturday
    const sunday = itemsFor(list, '2026-12-27')
    const cu = sunday.find((i) => i.id === 'm-dcdpmo-cu')!
    expect(cu).toMatchObject({ due: '15:00', days: [0], catchUpFor: 'm-dcdpmo', section: 'Weekend Catch-up' })
    expect(list.find((i) => i.id === 'm-dcdpmo')!.due).toBe('22:00')
    expect(list.find((i) => i.id === 'm-safety')!.due).toBe('22:00')
    expect(sunday.map((i) => i.id)).not.toContain('m-dsp-dii4-cu')
    expect(sunday.map((i) => i.id)).toContain('m-dsp-dii4')
    expect(cu.text).toBe('Catch-up for Friday and Saturday: Ensure projected DC DPMO is under 2,000')
    expect(ids('2026-12-21')).not.toContain('m-dcdpmo-cu') // catch-ups only on Sunday
    expect(sunday.map((i) => i.id)).not.toContain('m-vorr-cu') // Monday-only task has none
    expect(sunday.map((i) => i.id)).not.toContain('m-ongoing-review-cu')
    expect(ids('2026-12-21')).toContain('m-ongoing-review')
    expect(new Set(list.map((i) => i.id)).size).toBe(list.length)
  })

  it('Dispatcher: the DII5 Asana SOP, every day, standing rules in the Ongoing box', () => {
    const list = DEFAULT_LISTS.dispatcher
    expect(new Set(list.map((i) => i.id)).size).toBe(list.length)
    const sat = itemsFor(list, '2026-12-26').map((i) => i.id)
    expect(sat).toContain('d-wave-times')
    expect(sat).toContain('d-love-letter')
    expect(list.find((i) => i.id === 'd-scheduling')).toMatchObject({ due: '13:00' })
    expect(standing(list).map((i) => i.id)).toContain('d-discord')
    const dii4 = defaultList('dispatcher', 'DII4')
    const due = (l: typeof list, id: string) => l.find((i) => i.id === id)!.due
    expect(due(dii4, 'd-edv-charge')).toBe('09:30')
    expect(due(list, 'd-edv-charge')).toBe('08:45')
    expect(due(dii4, 'd-ld-leaves')).toBe('21:45')
    expect(due(dii4, 'd-love-letter')).toBe('22:30')
    expect(due(dii4, 'd-vto-offer')).toBe('09:00')
    expect(dii4.map((i) => i.id)).toEqual(list.map((i) => i.id))
    expect(defaultList('dispatcher', 'DII5')).toBe(list)
    // A DII4 owner edit is stored against the DII4 times, so unchanged times stay DII4's.
    const p4 = makePatch('dispatcher', dii4.map((i) => (i.id === 'd-bags' ? { ...i, text: 'Make bags' } : i)), 'DII4')
    expect(p4.changed).toEqual({ 'd-bags': { text: 'Make bags' } })
    expect(due(resolveList('dispatcher', p4, 'DII4'), 'd-bags')).toBe('10:45')
    expect(sat).not.toContain('d-discord')
  })

  it('owner edits are stored as changes, so later code changes still show', () => {
    const def = DEFAULT_LISTS['ops-manager']
    // Old full copy: catch-ups baked in (incl. ones since removed), old due times, one wording edit, a missing new task.
    const old = def.filter((i) => i.id !== 'm-capacity-future').map((i) => (i.id === 'm-dcdpmo' ? { ...i, due: '17:00' } : i.id === 'm-ongoing-review' ? { ...i, text: 'Up-to-date on the Ongoing list today' } : i))
    old.push({ id: 'm-dsp-dii4-cu', section: 'Weekend Catch-up', due: '15:00', days: [0], catchUpFor: 'm-dsp-dii4', text: 'Catch-up: x' })
    const got = resolveList('ops-manager', old)
    expect(got.find((i) => i.id === 'm-dcdpmo')!.due).toBe('22:00')
    expect(got.find((i) => i.id === 'm-ongoing-review')!.text).toBe('Up-to-date on the Ongoing list today')
    expect(got.map((i) => i.id)).toContain('m-capacity-future')
    expect(got.map((i) => i.id)).not.toContain('m-dsp-dii4-cu')
    expect(got.map((i) => i.id)).toEqual(def.map((i) => i.id))
    // New-style save: change one text, delete one task, add one, move one to the top.
    const edit = def.filter((i) => !i.catchUpFor && i.id !== 'm-vsa').map((i) => (i.id === 'm-dsb' ? { ...i, text: 'S-ND-NR is zero' } : i))
    edit.unshift({ ...edit.splice(edit.findIndex((i) => i.id === 'm-otd'), 1)[0]! })
    edit.push({ id: 'x-new', section: 'Fleet', text: 'Wash the vans', every: 'week' })
    const patch = makePatch('ops-manager', edit)
    expect(patch.changed).toEqual({ 'm-dsb': { text: 'S-ND-NR is zero' } })
    expect(patch.removed).toEqual(['m-vsa'])
    expect(JSON.stringify(patch)).not.toContain('-cu')
    const back = resolveList('ops-manager', patch)
    const own = back.filter((i) => !i.catchUpFor)
    expect(own[0]!.id).toBe('m-otd')
    expect(own.map((i) => i.id)).not.toContain('m-vsa')
    expect(own.at(-1)!.id).toBe('x-new')
    expect(back.find((i) => i.id === 'm-dsb-cu')!.text).toContain('S-ND-NR is zero') // catch-ups follow the edit
    // A task added in code later shows up next to its neighbour; a due time changed in code still applies.
    const code = CODE_LISTS['ops-manager']
    const i = code.findIndex((t) => t.id === 'm-dsb')
    code.splice(i + 1, 0, { id: 'm-new-code', section: 'Day of Ops', due: '20:00', days: [0, 1, 2, 3, 4], text: 'New in code' })
    code.find((t) => t.id === 'm-dsb')!.due = '21:00'
    try {
      const later = resolveList('ops-manager', patch).filter((t) => !t.catchUpFor)
      const k = later.findIndex((t) => t.id === 'm-dsb')
      expect(later[k + 1]!.id).toBe('m-new-code')
      expect(later[k]).toMatchObject({ text: 'S-ND-NR is zero', due: '21:00' })
    } finally {
      code.splice(i + 1, 1)
      code.find((t) => t.id === 'm-dsb')!.due = '22:00'
    }
  })

  it('one-time tasks: show from the day added, late after the due time, filed under the due date', () => {
    const t = { id: 'a-1', section: 'One-Time Tasks', text: 'Order cones', every: 'once' as const, dueDate: '2026-12-23', due: '17:00', createdOn: '2026-12-21' }
    expect(itemsFor([t], '2026-12-20')).toHaveLength(0)
    expect(itemsFor([t], '2026-12-21')).toHaveLength(1)
    expect(itemsFor([t], '2026-12-30')).toHaveLength(1) // still there (late) until done; the page hides it after it's done
    expect(periodOf(t, '2026-12-21')).toBe('2026-12-23')
    expect(itemState(t, {}, '2026-12-21', '2026-12-21', 0)).toBe('open')
    expect(itemState(t, {}, '2026-12-23', '2026-12-23', 16 * 60)).toBe('soon')
    expect(itemState(t, {}, '2026-12-23', '2026-12-23', 17 * 60 + 1)).toBe('late')
    expect(itemState(t, {}, '2026-12-25', '2026-12-25', 0)).toBe('late')
    expect(itemState(t, { 'a-1': { by: 'O', at: 1 } }, '2026-12-25', '2026-12-25', 0)).toBe('done')
    expect(cleanList([{ ...t, dueDate: '' }])).toEqual([]) // a one-time task needs a due date
    expect(cleanList([t])).toEqual([t])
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
    expect(s).toEqual({ total: 2, complete: 1, late: 1, missed: 0 })
  })

  it('knows when weekly, monthly and quarterly tasks are due', () => {
    expect(dueDate({ id: 'a', section: 'x', text: 'x', every: 'week' }, '2026-12-21')).toBe('2026-12-26') // Saturday
    expect(dueDate({ id: 'a', section: 'x', text: 'x', every: 'month' }, '2026-12-03')).toBe('2026-12-31')
    expect(dueDate({ id: 'a', section: 'x', text: 'x', every: 'month', dueDay: 15 }, '2026-12-03')).toBe('2026-12-15')
    expect(dueDate({ id: 'a', section: 'x', text: 'x', every: 'month', dueDay: 31 }, '2026-02-03')).toBe('2026-02-28')
    expect(dueDate({ id: 'a', section: 'x', text: 'x', every: 'quarter' }, '2026-11-03')).toBe('2026-12-31')
    const sched = { id: 'a', section: 'x', text: 'x', every: 'month' as const, dueDay: 15 }
    expect(itemState(sched, {}, '2026-12-16', '2026-12-16', 0)).toBe('late')
    expect(itemState(sched, {}, '2026-12-15', '2026-12-15', 0)).toBe('soon')
  })

  it('counts weekly tasks done several times', () => {
    const item = { id: 'm-shoutouts', section: 'T', text: 'Send a shoutout', every: 'week' as const, times: 3 }
    const A = { by: 'A', at: 1 }
    const done = { 'm-shoutouts': A, 'm-shoutouts.2': A }
    expect(ticksOf(item, done)).toHaveLength(2)
    expect(itemState(item, done, '2026-12-23', '2026-12-23', 23 * 60)).toBe('open') // week not over
    expect(itemState(item, done, '2026-12-26', '2026-12-26', 0)).toBe('soon') // due today (Saturday)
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

  it('check-offs are permanent: server time, today only, write-up editable, undo needs the owner PIN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-21T18:00:00Z')) // 1 PM ET, noon CT
    try {
      const env = { CHECKLISTS: fakeKv(), OWNER_PIN: '9' }
      const tick = (o: Record<string, unknown>) => onRequestPost({ request: post({ action: 'check', list: 'dispatcher', by: 'Sam', ...o }), env })
      const r = await tick({ station: 'DII4', date: '2026-12-21', id: 'd-bags', at: Date.now() - 3 * 3600e3 })
      expect(r.status).toBe(200)
      const rec = (await r.json()).done
      expect(rec.at).toBe(Date.now()) // a typed time is ignored
      expect(rec.saved).toBe(rec.at)
      await tick({ station: 'DII5', date: '2026-12-21', id: 'd-bags', by: 'Ann' })
      expect((await tick({ station: 'DII4', date: '2026-12-21', id: 'd-bags', by: 'Lee' })).status).toBe(409) // no re-tick
      expect((await tick({ station: 'DII4', date: '2026-12-20', id: 'd-buds' })).status).toBe(400) // not a past day
      expect((await tick({ station: 'DII4', date: '2026-12-22', id: 'd-buds' })).status).toBe(400) // nor a future one
      expect((await tick({ station: 'DII4', date: '2026-12-21', id: 'no-such' })).status).toBe(400)
      let body = await (await onRequestGet({ request: get('station=DII4&date=2026-12-21&list=dispatcher'), env })).json()
      expect(Object.keys(body.done)).toEqual(['d-bags'])
      expect(body.done['d-bags'].by).toBe('Sam')
      // Write-up edit keeps who and when.
      vi.setSystemTime(new Date('2026-12-21T19:00:00Z'))
      const n = await (await onRequestPost({ request: post({ action: 'note', station: 'DII4', date: '2026-12-21', list: 'dispatcher', id: 'd-bags', note: 'All 40 made', at: 5, by: 'X' }), env })).json()
      expect(n.done).toEqual({ by: 'Sam', at: rec.at, saved: rec.saved, note: 'All 40 made' })
      // Undo: owner PIN only.
      const un = (pin: string) => onRequestPost({ request: new Request('https://x.test/api/checklist', { method: 'POST', body: JSON.stringify({ action: 'uncheck', station: 'DII4', date: '2026-12-21', list: 'dispatcher', id: 'd-bags' }), headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': pin } }), env })
      expect((await un('1')).status).toBe(403)
      expect((await un('9')).status).toBe(200)
      body = await (await onRequestGet({ request: get('station=DII4&date=2026-12-21&list=dispatcher'), env })).json()
      expect(body.done).toEqual({})
      // Until 4 AM a late close-out still lands on yesterday's page.
      vi.setSystemTime(new Date('2026-12-22T06:30:00Z')) // 12:30 AM CT
      expect((await tick({ station: 'DII4', date: '2026-12-21', id: 'd-love-letter' })).status).toBe(200)
      vi.setSystemTime(new Date('2026-12-22T11:00:00Z')) // 5 AM CT
      expect((await tick({ station: 'DII4', date: '2026-12-21', id: 'd-close-out' })).status).toBe(400)
      // Weekly and counted ticks file under the week's Sunday; a long write-up is read from the value.
      vi.setSystemTime(new Date('2026-12-23T18:00:00Z'))
      const om = (id: string, note?: string) => onRequestPost({ request: post({ action: 'check', station: 'ALL', date: '2026-12-20', list: 'ops-manager', id, by: 'Orlando', ...(note ? { note } : {}) }), env })
      expect((await om('m-shoutouts.2')).status).toBe(200)
      expect((await om('m-afm', 'é'.repeat(590))).status).toBe(200)
      expect((await onRequestPost({ request: post({ action: 'check', station: 'ALL', date: '2026-12-23', list: 'ops-manager', id: 'm-staff', by: 'Orlando' }), env })).status).toBe(400)
      // One-time tasks file under their due date, whatever day they're done (early or late).
      await env.CHECKLISTS.put('added:ALL:ops-manager', JSON.stringify([{ id: 'a-1', section: 'One-Time Tasks', text: 'Cones', every: 'once', dueDate: '2026-12-21', due: '17:00' }, { id: 'a-2', section: 'One-Time Tasks', text: 'Vans', every: 'once', dueDate: '2026-12-30' }]))
      const once = (id: string, date: string) => onRequestPost({ request: post({ action: 'check', station: 'ALL', date, list: 'ops-manager', id, by: 'Orlando' }), env })
      expect((await once('a-1', '2026-12-21')).status).toBe(200) // late
      expect((await once('a-2', '2026-12-30')).status).toBe(200) // early
      expect((await once('a-2', '2026-12-23')).status).toBe(400) // only under its due date
      const week = await (await onRequestGet({ request: get('station=ALL&date=2026-12-20&list=ops-manager'), env })).json()
      expect(Object.keys(week.done).sort()).toEqual(['m-afm', 'm-shoutouts.2'])
      expect(week.done['m-afm'].note).toHaveLength(590)
    } finally {
      vi.useRealTimers()
    }
  })
  it('Not completed: needs a reason, shows in reads, and a later Mark done replaces it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-21T18:00:00Z'))
    try {
      const env = { CHECKLISTS: fakeKv(), OWNER_PIN: '9' }
      const tick = (o: Record<string, unknown>) => onRequestPost({ request: post({ action: 'check', station: 'DII5', date: '2026-12-21', list: 'dispatcher', id: 'd-bags', by: 'Sam', ...o }), env })
      expect((await tick({ missed: true })).status).toBe(400) // reason required
      const m = await tick({ missed: true, note: 'Ran out of bags' })
      expect(m.status).toBe(200)
      expect((await m.json()).done).toMatchObject({ by: 'Sam', missed: true, note: 'Ran out of bags' })
      expect((await tick({ missed: true, note: 'again' })).status).toBe(409)
      // Write-up of a Not completed mark can change but not be emptied.
      expect((await onRequestPost({ request: post({ action: 'note', station: 'DII5', date: '2026-12-21', list: 'dispatcher', id: 'd-bags', note: '' }), env })).status).toBe(400)
      let day = await (await onRequestGet({ request: get('station=DII5&date=2026-12-21&list=dispatcher'), env })).json()
      expect(day.done['d-bags'].missed).toBe(true)
      let range = await (await onRequestGet({ request: get('station=DII5&list=dispatcher&from=2026-12-21&to=2026-12-21'), env })).json()
      expect(range.entries[0]).toMatchObject({ id: 'd-bags', by: 'Sam', missed: true, note: 'Ran out of bags' })
      // Done later: a real tick replaces it, with its own time.
      vi.setSystemTime(new Date('2026-12-21T20:00:00Z'))
      const d = await tick({ by: 'Ann' })
      expect(d.status).toBe(200)
      expect((await d.json()).done).toEqual({ by: 'Ann', at: Date.now(), saved: Date.now() })
      expect((await tick({ missed: true, note: 'x' })).status).toBe(409) // a real tick stays
      day = await (await onRequestGet({ request: get('station=DII5&date=2026-12-21&list=dispatcher'), env })).json()
      expect(day.done['d-bags'].missed).toBeUndefined()
      range = await (await onRequestGet({ request: get('station=DII5&list=dispatcher&from=2026-12-21&to=2026-12-21'), env })).json()
      expect(range.entries[0].missed).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns every tick in a date range for reports', async () => {
    const env = { CHECKLISTS: fakeKv() }
    const seed = (k: string, rec: object) => env.CHECKLISTS.put(k, JSON.stringify(rec), { metadata: rec })
    await seed('done:ALL:2026-12-21:ops-manager:m-shoutouts', { by: 'Cliff', at: 1, saved: 1 })
    await seed('done:ALL:2026-12-21:ops-manager:m-shoutouts.2', { by: 'Cliff', at: 2, saved: 2 })
    await seed('done:ALL:2026-12-23:ops-manager:m-uniform', { by: 'Cliff', at: 3 })
    await seed('done:ALL:2026-12-28:ops-manager:m-uniform', { by: 'Cliff', at: 4 })
    await seed('done:DII4:2026-12-21:dispatcher:d-bags', { by: 'Sam', at: 5 })
    const body = await (await onRequestGet({ request: get('station=ALL&list=ops-manager&from=2026-12-21&to=2026-12-27'), env })).json()
    expect(body.entries.map((e: { period: string; id: string; n: number }) => `${e.period} ${e.id} ${e.n}`).sort()).toEqual(['2026-12-21 m-shoutouts 1', '2026-12-21 m-shoutouts 2', '2026-12-23 m-uniform 1'])
    expect(body.entries.find((e: { n: number }) => e.n === 2).saved).toBe(2)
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

  it('owner adds and deletes tasks, kept apart from the list and returned with tasks', async () => {
    const env = { CHECKLISTS: fakeKv(), OWNER_PIN: '9' }
    const add = (pin: string, item: unknown) => new Request('https://x.test/api/checklist', { method: 'POST', body: JSON.stringify({ action: 'add-task', station: 'ALL', list: 'ops-manager', item }), headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': pin } })
    const item = { text: 'Order cones', section: 'One-Time Tasks', every: 'once', dueDate: '2026-12-23', due: '17:00', createdOn: '2026-12-21' }
    expect((await onRequestPost({ request: add('1', item), env })).status).toBe(403)
    const res = await (await onRequestPost({ request: add('9', item), env })).json()
    expect(res.added).toHaveLength(1)
    const id = res.added[0].id
    expect(id).toMatch(/^a-/)
    expect((await onRequestPost({ request: add('9', { text: 'x', every: 'once' }), env })).status).toBe(400) // no due date
    const day = await (await onRequestGet({ request: get('station=ALL&date=2026-12-21&list=ops-manager'), env })).json()
    expect(day.items).toBeNull() // the starting list is untouched
    expect(day.added[0]).toMatchObject({ id, text: 'Order cones', dueDate: '2026-12-23' })
    const range = await (await onRequestGet({ request: get('station=ALL&list=ops-manager&from=2026-12-20&to=2026-12-26'), env })).json()
    expect(range.tasks.at(-1).id).toBe(id)
    expect(range.tasks.length).toBe(DEFAULT_LISTS['ops-manager'].length + 1)
    const del = await (await onRequestPost({ request: post({ action: 'remove-task', station: 'ALL', list: 'ops-manager', id }), env })).json()
    expect(del.added).toEqual([])
  })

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
    const box = screen.getByRole('checkbox', { name: /VTO offered and assigned/ })
    await user.click(box)
    await user.type(screen.getByLabelText(/Write-up/), 'Offer posted')
    await user.click(screen.getByRole('button', { name: 'Mark done' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/Type your name at the top/)
    expect(box).not.toBeChecked()
    await user.type(screen.getByPlaceholderText('First and last'), 'Sam Lee')
    await user.click(screen.getByRole('button', { name: 'Mark done' }))
    await waitFor(() => expect(box).toBeChecked())
    expect(screen.getByText(/by Sam Lee/)).toBeInTheDocument()
    expect(screen.getByText('Offer posted')).toBeInTheDocument()
    expect(Object.keys(localStorage).some((k) => k.startsWith('brdzChecklist:done:'))).toBe(true)
  })

  it('Ops Manager: greets Orlando, no station toggle, counted logs with write-up and date, Meetings last', async () => {
    const urls: string[] = []
    const posts: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
      urls.push(u)
      if (init?.method === 'POST') { const b = JSON.parse(String(init.body)); posts.push(b); return new Response(JSON.stringify({ ok: true, done: { by: b.by, at: b.at || Date.now(), note: b.note } }), { headers: { 'Content-Type': 'application/json' } }) }
      return new Response(JSON.stringify({ done: {}, items: null }), { headers: { 'Content-Type': 'application/json' } })
    }))
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/checklists/ops-manager']}><AppRoutes /></MemoryRouter>)
    expect(await screen.findByText('Welcome, Orlando')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('First and last')).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Station' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Dispatcher checklist ·/)).not.toBeInTheDocument()
    expect(screen.getByText(/Coaching queue is empty for drivers working today/)).toBeInTheDocument()
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(headings.slice(-2)).toEqual(['Meetings', 'Ongoing'])
    const ongoingBox = screen.getAllByRole('heading', { level: 3 }).find((h) => h.textContent === 'Ongoing')!.parentElement!
    expect(within(ongoingBox).getByRole('checkbox', { name: /Looked over the Ongoing list today/ })).toBeInTheDocument()
    expect(within(ongoingBox).getByText('Vans acceptably clean')).toBeInTheDocument()
    expect(screen.getByText(/Respond to property and vehicle incidents/)).toBeInTheDocument()
    expect(urls.some((u) => u.includes('station=ALL') && u.includes('list=ops-manager'))).toBe(true)

    const shout = screen.getByText('Send a shoutout').closest('li')!
    expect(shout).toHaveTextContent(/Weekly · due Sat, 12\/\d+ · 0 of 21 done this week/)
    await user.click(within(shout).getByRole('button', { name: 'Log one' }))
    expect(within(shout).queryByLabelText('Completed date and time')).not.toBeInTheDocument()
    await user.type(within(shout).getByLabelText(/Write-up/), 'Shoutout to Maria')
    await user.click(within(shout).getByRole('button', { name: 'Mark done' }))
    await waitFor(() => expect(shout).toHaveTextContent(/1 of 21 done this week/))
    expect(shout).toHaveTextContent('Shoutout to Maria')
    const sent = posts.find((p) => p.action === 'check')!
    expect(sent).toMatchObject({ id: 'm-shoutouts', by: 'Orlando', note: 'Shoutout to Maria', station: 'ALL' })
    expect(sent.at).toBeUndefined()
    expect(within(shout).queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit list' }))
    expect(screen.getByLabelText('Owner PIN')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save list' })).not.toBeInTheDocument()
  })

  it('Ops Manager: owner adds a one-time task with the Add task button', async () => {
    const added: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      const ok = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } })
      if (init?.method === 'POST') {
        const b = JSON.parse(String(init.body))
        if (b.action === 'owner-check') return ok({ ok: true, owner: true })
        if (b.action === 'add-task') { added.push({ ...b.item, id: 'a-1' }); return ok({ ok: true, added }) }
      }
      return ok({ done: {}, items: null, added })
    }))
    sessionStorage.clear()
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/checklists/ops-manager']}><AppRoutes /></MemoryRouter>)
    await user.click(await screen.findByRole('button', { name: 'Add task' }))
    await user.type(screen.getByLabelText('Owner PIN'), '9')
    await user.click(screen.getByRole('button', { name: 'Unlock editing' }))
    const form = await screen.findByRole('form', { name: 'Add a task' })
    expect(within(form).getByLabelText('Repeat')).toHaveValue('once')
    await user.type(within(form).getByLabelText('Task'), 'Order more cones')
    await user.click(within(form).getByRole('button', { name: 'Add task' }))
    await waitFor(() => expect(added).toHaveLength(1))
    expect(added[0]).toMatchObject({ text: 'Order more cones', every: 'once', due: '17:00', section: 'One-Time Tasks' })
    expect(await screen.findByRole('checkbox', { name: /Order more cones/ })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toContain('One-Time Tasks')
  })
})
