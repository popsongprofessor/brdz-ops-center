import { describe, expect, it } from 'vitest'
import { driverMessage } from './messages'
import { balanceOf, coverHit, effect, groupEffect, maybeCovered, reviewReason, setBalance, shiftsLost, uncoverHit, type Data, type Hit } from './rules'

let n = 0
const hit = (o: Partial<Hit>): Hit => ({ id: `h${n++}`, station: 'DII5', driverId: 'a', type: 'speeding', date: '2026-10-01', time: '12:00', status: 'archived', outcome: 'points', ...o })
const data = (hits: Hit[], o: Partial<Data> = {}): Data => ({ drivers: [{ id: 'a', name: 'Al Pine', station: 'DII5' }, { id: 't', name: 'Tia Oak', station: 'DII5' }], hits, sets: [], batches: [], owed: [], drafts: {}, deferByDefault: false, sender: 'Wes', ...o })
const bal = (d: Data, on: string, id = 'a') => balanceOf(d, id, on).balance

describe('Keeping It Safe points', () => {
  it('gives each hit type its policy points', () => {
    for (const [type, p] of [['speeding', 1], ['seatbelt', 1], ['rolling_stop', 1], ['distraction', 1], ['following', 1], ['stop_6plus', 2], ['phone', 2], ['yellow', 0], ['red', 3]] as const)
      expect(bal(data([hit({ type })]), '2026-10-02')).toBe(p)
  })
  it('counts only confirmed points', () => {
    for (const status of ['new', 'disputed', 'todo', 'assign'] as const) expect(bal(data([hit({ status, outcome: undefined })]), '2026-10-02')).toBe(0)
    expect(bal(data([hit({ outcome: 'dismissed' })]), '2026-10-02')).toBe(0)
  })
  it('resets to 0 after 6 weeks and to -1 after 12, from the last hit', () => {
    const d = data([hit({}), hit({ date: '2026-10-10' })])
    expect(bal(d, '2026-11-20')).toBe(2)
    expect(bal(d, '2026-11-21')).toBe(0)
    expect(bal(d, '2027-01-01')).toBe(0)
    expect(bal(d, '2027-01-02')).toBe(-1)
    expect(balanceOf(d, 'a', '2026-11-01').next).toMatchObject({ date: '2026-11-21', to: 0 })
  })
  it('applies resets between hits, so a grace point absorbs the next one', () => {
    const d = data([hit({ date: '2026-01-01' }), hit({ date: '2026-06-01' })])
    expect(bal(d, '2026-06-01')).toBe(0)
  })
  it('yellow lights do not restart the clock', () => {
    expect(bal(data([hit({}), hit({ type: 'yellow', date: '2026-11-01', outcome: 'coached' })]), '2026-11-12')).toBe(0)
  })
  it('gives new drivers 2 grace points; an unused extra one ends after 3 weeks', () => {
    const drivers = [{ id: 'a', name: 'Al Pine', station: 'DII5' as const, firstRoute: '2026-10-01' }]
    expect(bal(data([], { drivers }), '2026-10-21')).toBe(-2)
    expect(bal(data([], { drivers }), '2026-10-22')).toBe(-1)
    expect(bal(data([hit({ date: '2026-10-05' })], { drivers }), '2026-10-25')).toBe(-1)
    expect(bal(data([hit({ date: '2026-10-05' }), hit({ date: '2026-10-06' })], { drivers }), '2026-10-25')).toBe(0)
  })
  it('charges the trainer 25%', () => {
    for (const [type, p] of [['speeding', 0.25], ['phone', 0.5], ['red', 0.75]] as const) {
      const d = data([hit({ type, trainerId: 't' })])
      expect(bal(d, '2026-10-02', 't')).toBe(p)
    }
  })
  it('loses 1, 2, then 3 shifts, never more', () => {
    expect([[-1, 0], [0, 1], [1, 2], [2, 3], [3, 4], [0, 2], [0, 3], [2, 5]].map(([a, b]) => shiftsLost(a, b))).toEqual([0, 1, 2, 3, 3, 2, 3, 3])
    expect([[0, 0.25], [0.75, 1], [1, 1.25], [0.5, 1.5]].map(([a, b]) => shiftsLost(a, b, true))).toEqual([0, 1, 0, 1])
  })
  it('a set balance replaces what came before', () => {
    const d = setBalance(data([hit({})]), { id: 's', driverId: 'a', date: '2026-10-05', balance: 2, lastHit: '2026-09-20' })
    expect(bal(d, '2026-10-06')).toBe(2)
    expect(bal(d, '2026-11-01')).toBe(0)
  })
  it('an older hit confirmed after the balance was typed still adds to it', () => {
    const old = hit({ status: 'todo', outcome: undefined, date: '2026-10-03' })
    const d = setBalance(data([hit({}), old]), { id: 's', driverId: 'a', date: '2026-10-05', balance: 2, lastHit: '2026-10-01' })
    expect(groupEffect(d, [old])).toMatchObject({ add: 1, before: 2, after: 3, shifts: 3 })
    expect(bal({ ...d, hits: [d.hits[0], { ...old, status: 'archived', outcome: 'points' }] }, '2026-10-06')).toBe(3)
  })
  it('projects on top of earlier verified hits still waiting', () => {
    const first = hit({ status: 'todo', outcome: undefined }), second = hit({ status: 'todo', outcome: undefined, date: '2026-10-03' })
    expect(effect(data([second, first]), second)).toEqual({ add: 1, before: 1, after: 2, shifts: 2 })
  })
  it('asks for a formal review on a red light or 3 points in a day', () => {
    const one = hit({ type: 'phone', time: '10:00' }), two = hit({ time: '15:00' }), red = hit({ type: 'red', date: '2026-10-09' })
    const d = data([one, two, red])
    expect(reviewReason(d, one)).toBeNull()
    expect(reviewReason(d, two)).toBe('3 points in one day')
    expect(reviewReason(d, red)).toBe('Red light')
  })
  const open = (o: Partial<Hit>) => hit({ status: 'todo', outcome: undefined, ...o })
  it('counts excused hits as nothing', () => expect(bal(data([hit({ outcome: 'excused' })]), '2026-10-02')).toBe(0))
  it('one message for several hits, each its own downgrade, deferred', () => {
    const hs = [open({ type: 'phone', date: '2026-11-30' }), open({ type: 'phone', date: '2026-12-04' }), open({ type: 'rolling_stop', date: '2026-12-15' })], d = data(hs)
    expect(groupEffect(d, hs)).toMatchObject({ add: 5, before: 0, after: 3, shifts: 7 })
    const m = driverMessage(d, hs, { defer: true })
    expect(m).toContain('Hey Al, I double-checked your two phone distraction hits from November 30th and December 4th, along with your rolling stop from December 15th, and unfortunately, all three are legitimate.')
    expect(m).toContain('-Rolling stop, December 15th: balance 0 to 1, 1 day off\n-Phone distraction hit, November 30th: balance 1 to 3, 3 days off\n-Phone distraction hit, December 4th: balance stays at 3, 3 days off')
    expect(m).toContain('Your balance is now 3, which is the maximum. This would normally result in 7 days off in total. Because we are all hands on deck for Peak')
    expect(m).toContain('-Never touch the phone anytime the van is moving.\n-Watch out for and stop at every single stop sign.')
    expect(hs.every((h) => reviewReason(d, h) === null)).toBe(true)
  })
  it('mentions a dispute the driver won', () => {
    const h = open({ date: '2026-11-18' }), won = hit({ date: '2026-11-23', outcome: 'dismissed' })
    const m = driverMessage(data([h, won]), [h], { won: [won], shiftNote: 'Sat, Nov 28' })
    expect(m).toContain('your two speeding hits from Wednesday, November 18th and Monday, November 23rd.')
    expect(m).toContain('your speeding hit from November 23rd was successfully disputed')
    expect(m).toContain('takes your balance from 0 to 1. This results in 1 day off: Sat, Nov 28.')
  })
  it('a hit covered by a free point is a warning', () => {
    const h = open({ date: '2026-10-05' }), d = data([h], { sets: [{ id: 's', driverId: 'a', date: '2026-10-01', balance: -1, covers: [] }] })
    expect(driverMessage(d, [h])).toContain('slide as a warning'); expect(driverMessage(d, [h])).not.toContain('day off')
  })
  it('counts a message still waiting for its points, once', () => {
    const sent = hit({ status: 'assign', outcome: undefined }), h = open({ date: '2026-10-03' })
    expect(groupEffect(data([sent, h]), [h])).toMatchObject({ add: 1, before: 1, after: 2, shifts: 2 })
  })
  it('Clifford: balance 1, then speeding and two phone hits = 2 + 3 + 3 days, balance 3', () => {
    const hs = [open({ type: 'phone', date: '2026-12-16' }), open({ type: 'phone', date: '2026-12-17' }), open({ date: '2026-12-20' })]
    const d = data([hit({ type: 'seatbelt', date: '2026-12-06' }), ...hs]), e = groupEffect(d, hs)
    expect(e).toMatchObject({ before: 1, after: 3, shifts: 8 })
    expect(e.steps.map((x) => [x.id, x.after, x.shifts])).toEqual([[hs[2].id, 2, 2], [hs[0].id, 3, 3], [hs[1].id, 3, 3]])
    expect(bal({ ...d, hits: d.hits.map((h) => ({ ...h, status: 'archived', outcome: 'points' })) }, '2026-12-22')).toBe(3)
  })
  it('a hit at the maximum still costs 3 days; a trainer share there does not', () => {
    const sets = [{ id: 's', driverId: 'a', date: '2026-10-01', balance: 3, covers: [] }, { id: 's2', driverId: 't', date: '2026-10-01', balance: 3, covers: [] }]
    const h = open({ date: '2026-10-05', trainerId: 't' }), d = data([h], { sets })
    expect(groupEffect(d, [h])).toMatchObject({ before: 3, after: 3, shifts: 3 })
    expect(driverMessage(d, [h])).toContain('This keeps your balance at 3, which is the maximum. This results in 3 days off.')
    expect(effect(d, h, 't')).toMatchObject({ before: 3, after: 3, shifts: 0 })
  })
  it('free points are used by the smallest hit first', () => {
    const hs = [open({ type: 'phone', date: '2026-10-05' }), open({ date: '2026-10-06' })]
    const d = data(hs, { sets: [{ id: 's', driverId: 'a', date: '2026-10-01', balance: -1, covers: [] }] })
    expect(groupEffect(d, hs)).toMatchObject({ before: -1, after: 2, shifts: 2 })
    expect(driverMessage(d, hs)).toContain('balance −1 to 0, covered by a free point')
  })
  it('a 6 week reset between two hits in one message still counts', () => {
    const hs = [open({ date: '2026-10-01' }), open({ date: '2026-11-20' })]
    expect(groupEffect(data(hs), hs).steps.map((x) => x.shifts)).toEqual([1, 1])
  })
  it('a hit already in the typed balance is archived without counting twice', () => {
    const h = open({ type: 'phone', date: '2026-12-04' }), later = open({ date: '2026-12-23' })
    const d = data([h, later], { sets: [{ id: 's', driverId: 'a', date: '2026-12-22', balance: 2, covers: [] }] })
    expect([maybeCovered(d, h), maybeCovered(d, later)]).toEqual([true, false])
    const done = coverHit(d, h.id, '2026-12-22')
    expect(done.hits[0]).toMatchObject({ status: 'archived', outcome: 'points', covered: true })
    expect(balanceOf(done, 'a', '2026-12-22')).toMatchObject({ balance: 2, lastHit: '2026-12-04' })
    const back = uncoverHit(done, h.id)
    expect(back.hits[0].status).toBe('new')
    expect(groupEffect(back, [back.hits[0]])).toMatchObject({ before: 2, after: 3, shifts: 3 })
  })
})
