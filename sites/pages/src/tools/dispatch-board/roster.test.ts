import { describe, expect, it } from 'vitest'
import type { VaFleetVan } from '../van-affinity/engine'
import { buildNightRoster, cortexList, nameKey, splitGas, type RosterInputs } from './roster'

const van = (vin4: string, type: string, extra: Partial<VaFleetVan> = {}): VaFleetVan => ({ vin4, name: `VAN${vin4}`, type: type as VaFleetVan['type'], grounded: false, lastResort: false, unavailable: false, status: 'Operational', vin: '', vanNo: String(Number(vin4) % 100), ...extra })
const drv = (name: string, extra: Record<string, unknown> = {}) => ({ name, block: 'Driver', co7: [], ncns7: false, pace: {}, aff: { EDV: 0, Gas: 0 }, edvOk: true, nursery: null, ...extra })

const inp: RosterInputs = {
  station: 'DII5', tomorrowDate: '2026-12-18', compiledAt: Date.now(),
  counts: { edv: 2, gas: 2, nursery: 1, ore: 0, c0: 0, ld: 0, bud: 1 },
  countsByType: { EDV: 2, XL: 1, L: 1, CDV: 0 },
  drivers: [
    drv('Nia Nursery', { nursery: { date: '2026-12-16', svc: 'Nursery Route Level 2' } }),
    drv('Fast Edv', { pace: { EDV: { avg: -20, n: 10 }, Gas: { avg: 10, n: 5 } } }),
    drv('Fast Gas', { pace: { EDV: { avg: 15, n: 5 }, Gas: { avg: -25, n: 10 } } }),
    drv('Newbie One', { pace: { EDV: { avg: 60, n: 2 }, Gas: { avg: 60, n: 2 } } }),
    drv('Middle Mo', { pace: { EDV: { avg: 0, n: 10 }, Gas: { avg: 0, n: 10 } } }),
    drv('Slow Sam', { pace: { EDV: { avg: 40, n: 10 }, Gas: { avg: 40, n: 10 } } }),
  ],
}
const fleet = [van('1001', 'EDV'), van('1002', 'EDV'), van('2001', 'XL'), van('3001', 'L'), van('3002', 'L')]
const history = [{ date: '2026-12-10', tid: '', name: 'Fast Edv', vin4: '1002' }, { date: '2026-12-11', tid: '', name: 'Fast Edv', vin4: '1002' }]

describe('night roster', () => {
  it('puts nursery first, then under-30 drivers, then the best fits, and gives everyone a van of their type', () => {
    const lifetime = { [nameKey('Newbie One')]: 12, [nameKey('Slow Sam')]: 300, [nameKey('Middle Mo')]: 200, [nameKey('Fast Edv')]: 400, [nameKey('Fast Gas')]: 400 }
    const r = buildNightRoster(inp, { fleet, history, lifetime, picks: { type: {}, van: {} } })
    const kind = (n: string) => r.rows.find((x) => x.name === n)?.kind
    expect(kind('Nia Nursery')).toBe('Nursery')
    expect(['EDV', 'XL', 'L']).toContain(kind('Newbie One'))
    expect(kind('Fast Edv')).toBe('EDV')
    expect(['XL', 'L']).toContain(kind('Fast Gas'))
    expect(kind('Slow Sam')).toBe('BUD')
    expect(r.rows.find((x) => x.name === 'Fast Edv')?.vin4).toBe('1002')
    expect(r.rows.find((x) => x.name === 'Nia Nursery')?.vin4).toMatch(/^(2001|3001|3002)$/)
    expect(r.lifetimeLoaded).toBe(true)
  })
  it('flags a van shortage per type', () => {
    const r = buildNightRoster({ ...inp, countsByType: { EDV: 3, XL: 1, L: 1, CDV: 0 } }, { fleet, history, lifetime: null, picks: { type: {}, van: {} } })
    expect(r.shortages.find((s) => s.type === 'EDV')).toMatchObject({ routes: 3, vans: 2, short: 1 })
    expect(r.warn[0]).toMatch(/Lifetime route counts are not loaded/)
  })
  it('honors dispatch picks for type and van', () => {
    const r = buildNightRoster(inp, { fleet, history, lifetime: null, picks: { type: { 'Slow Sam': 'EDV', 'Fast Gas': 'BUD' }, van: { 'Slow Sam': '1001' } } })
    expect(r.rows.find((x) => x.name === 'Slow Sam')).toMatchObject({ kind: 'EDV', vin4: '1001' })
    expect(r.rows.find((x) => x.name === 'Fast Gas')?.kind).toBe('BUD')
    expect(cortexList(r, (v) => `#${v}`)).toContain('Slow Sam · #1001')
  })
  it('splits gas drivers by the van type they know best', () => {
    const out = splitGas(['A', 'B'], { XL: 1, L: 1, CDV: 0 }, { [nameKey('A')]: { L: 5 }, [nameKey('B')]: { XL: 2, L: 1 } }, {})
    expect(out.A.type).toBe('L')
    expect(out.B.type).toBe('XL')
  })
})
