import { describe, expect, it } from 'vitest'
import { cortexTodo, isRouteDriver, planSwaps, scheduleToday } from './swaps'

const sched = scheduleToday([
  { station: 'DII5', date: '2026-12-18', driver: 'Ana Alpha', tid: 'A1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Ben Beta', tid: 'B1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Cy Gamma', tid: 'C1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Dee Delta', tid: 'D1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Eve Echo', tid: 'E1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Flo Fox', tid: 'F1', kind: 'shift', label: 'BUD', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Tia Trainer', tid: 'T1', kind: 'shift', label: 'Training', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-18', driver: 'Gus Gone', tid: 'G1', kind: 'block', label: 'Driver - 10:05 AM', status: 'CANCELLED' },
  { station: 'DII4', date: '2026-12-18', driver: 'Other Station', tid: 'O1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
  { station: 'DII5', date: '2026-12-17', driver: 'Yesterday Only', tid: 'Y1', kind: 'block', label: 'Driver - 10:05 AM', status: 'ACTIVE' },
], 'DII5', '2026-12-18')
const routes = [{ code: 'CX1', driver: 'Ana Alpha' }, { code: 'CX2', driver: 'Ben Beta' }, { code: 'CX3', driver: 'Cy Gamma' }]

describe('Step 3 swaps', () => {
  it('reads only today, this station, active rows', () => {
    expect(sched.map((p) => p.name)).toEqual(['Ana Alpha', 'Ben Beta', 'Cy Gamma', 'Dee Delta', 'Eve Echo', 'Flo Fox', 'Tia Trainer'])
  })
  it('moves awarded drivers off routes and suggests extras', () => {
    const p = planSwaps(routes, sched, { at: 1, vto: [{ name: 'Ana Alpha' }, { name: 'Eve Echo' }], bud: [{ name: 'Ben Beta' }] }, {})
    expect(p.free).toEqual(['Dee Delta'])
    expect(p.needs).toEqual([
      { code: 'CX1', from: 'Ana Alpha', why: 'VTO', to: 'Dee Delta', suggested: true },
      { code: 'CX2', from: 'Ben Beta', why: 'BUD', to: '', suggested: false },
    ])
    expect(p.leftover).toEqual([])
    expect(p.scheduledBud).toEqual(['Flo Fox'])
    expect(p.blocks.map((b) => `${b.kind} ${b.name} ${b.note}`)).toEqual(['BUD Ben Beta off CX2, route still needs a driver', 'VTO Ana Alpha off CX1, Dee Delta takes it', 'VTO Eve Echo had no route'])
    expect(cortexTodo(p)).toContain('CX1: Ana Alpha -> Dee Delta')
  })
  it('keeps dispatcher picks and lists unused extras', () => {
    const p = planSwaps(routes, sched, { at: 1, vto: [{ name: 'Ana Alpha' }], bud: [] }, { CX1: 'Eve Echo' })
    expect(p.needs[0]).toMatchObject({ to: 'Eve Echo', suggested: false })
    expect(p.leftover).toEqual(['Dee Delta'])
  })
  it('keeps sweepers out of swaps', () => {
    const p = planSwaps(routes, sched, { at: 1, vto: [{ name: 'Ana Alpha' }], bud: [] }, {}, ['Dee Delta'])
    expect(p.needs[0].to).toBe('Eve Echo')
  })
})

describe('who counts as a driver without a route', () => {
  it('keeps only the standard Driver shift from 9 AM on', () => {
    expect(isRouteDriver(['Driver - 10:05 AM'])).toBe(true)
    expect(isRouteDriver(['Driver'])).toBe(true)
    expect(isRouteDriver(['Driver - 7:40 AM'])).toBe(false)
    expect(isRouteDriver(['Cycle 0 - 7:40 AM'])).toBe(false)
    expect(isRouteDriver(['Management'])).toBe(false)
    expect(isRouteDriver(['Dispatch'])).toBe(false)
    expect(isRouteDriver(['Assistant Dispatcher'])).toBe(false)
    expect(isRouteDriver(['Driver - 10:05 AM', 'Management'])).toBe(false)
    expect(isRouteDriver(['Standard Parcel - Large Van'])).toBe(false)
  })
})
