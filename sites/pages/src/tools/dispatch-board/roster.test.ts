import { describe, expect, it } from 'vitest'
import type { VaFleetVan } from '../van-affinity/engine'
import { buildNightRoster, cortexList, cortexPayload, extraDrivers, NO_VAN, nameKey, splitGas, type RosterInputs } from './roster'

const van = (vin4: string, type: string, extra: Partial<VaFleetVan> = {}): VaFleetVan => ({ vin4, name: `VAN${vin4}`, type: type as VaFleetVan['type'], grounded: false, lastResort: false, unavailable: false, status: 'Operational', vin: '', vanNo: String(Number(vin4) % 100), ...extra })
const drv = (name: string, extra: Record<string, unknown> = {}) => ({ name, block: 'Driver', co7: [], ncns7: false, pace: {}, aff: { EDV: 0, Gas: 0 }, edvOk: true, nursery: null, ...extra })

const inp: RosterInputs = {
  station: 'DII5', tomorrowDate: '2026-12-18', compiledAt: Date.now(),
  counts: { edv: 2, gas: 3, nursery: 0, ore: 0, c0: 0, ld: 0, bud: 1 },   // no Nursery blocks at night: nursery drivers take a regular gas block
  countsByType: { EDV: 2, XL: 1, L: 2, CDV: 0 },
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
    expect(['XL', 'L']).toContain(kind('Nia Nursery'))
    expect(['EDV', 'XL', 'L']).toContain(kind('Newbie One'))
    expect(kind('Fast Edv')).toBe('EDV')
    expect(['XL', 'L']).toContain(kind('Fast Gas'))
    expect(kind('Slow Sam')).toBe('Not needed')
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
  it('always rosters nursery and under-30 drivers first, even with recent call-outs or NCNS', () => {
    const co = [{ date: '2026-12-15', type: 'CALL OUT' }]
    const tight: RosterInputs = {
      ...inp,
      counts: { edv: 1, gas: 1, nursery: 0, ore: 0, c0: 0, ld: 0, bud: 1 },
      countsByType: { EDV: 1, XL: 1, L: 0, CDV: 0 },
      drivers: [
        drv('Nia Nursery', { nursery: { date: '2026-12-16', svc: 'Nursery Route Level 2' }, co7: co }),
        drv('Newbie One', { ncns7: true, co7: co }),
        drv('Fast Edv', { pace: { EDV: { avg: -20, n: 10 }, Gas: { avg: 10, n: 5 } } }),
        drv('Fast Gas', { pace: { EDV: { avg: 15, n: 5 }, Gas: { avg: -25, n: 10 } } }),
      ],
    }
    const lifetime = { [nameKey('Newbie One')]: 5, [nameKey('Nia Nursery')]: 200, [nameKey('Fast Edv')]: 400, [nameKey('Fast Gas')]: 400 }
    const r = buildNightRoster(tight, { fleet, history, lifetime, picks: { type: {}, van: {} } })
    const kind = (n: string) => r.rows.find((x) => x.name === n)?.kind
    expect(['EDV', 'XL', 'L']).toContain(kind('Nia Nursery'))
    expect(['EDV', 'XL', 'L']).toContain(kind('Newbie One'))
    expect(['EDV', 'XL', 'L']).not.toContain(kind('Fast Edv'))
    expect(['EDV', 'XL', 'L']).not.toContain(kind('Fast Gas'))
  })
  it('gives a nursery driver without a Nursery block a gas route before faster gas drivers', () => {
    const one: RosterInputs = {
      ...inp,
      counts: { edv: 2, gas: 1, nursery: 0, ore: 0, c0: 0, ld: 0, bud: 0 },
      countsByType: { EDV: 2, XL: 0, L: 1, CDV: 0 },
      drivers: [
        drv('Nia Nursery', { nursery: { date: '2026-12-16', svc: 'Nursery Route Level 2' }, pace: { EDV: { avg: -30, n: 10 }, Gas: { avg: 40, n: 10 } } }),
        drv('Fast Gas', { pace: { EDV: { avg: 15, n: 5 }, Gas: { avg: -25, n: 10 } } }),
        drv('Fast Edv', { pace: { EDV: { avg: -20, n: 10 }, Gas: { avg: 10, n: 5 } } }),
      ],
    }
    const r = buildNightRoster(one, { fleet, history, lifetime: null, picks: { type: {}, van: {} } })
    expect(r.rows.find((x) => x.name === 'Nia Nursery')?.kind).toBe('L')
    expect(r.rows.find((x) => x.name === 'Fast Gas')?.kind).toBe('EDV')
  })
  it('gives a sweeper a van but no route or work block', () => {
    const r = buildNightRoster(inp, { fleet: [...fleet, van('3003', 'L')], history: [...history, { date: '2026-12-12', tid: '', name: 'Middle Mo', vin4: '3003' }], lifetime: null, picks: { type: { 'Middle Mo': 'Sweeper' }, van: {} } })
    const mo = r.rows.find((x) => x.name === 'Middle Mo')
    expect(mo).toMatchObject({ kind: 'Sweeper', code: '', vin4: '3003' })
    const routeVans = r.rows.filter((x) => x.code).map((x) => x.vin4)
    expect(routeVans).not.toContain('3003')
    const list = cortexList(r, (v) => `#${v}`)
    expect(list).toContain('Sweepers (1): van only, no work block')
    expect(list).toContain('Middle Mo · #3003')
  })
  it('keeps nursery drivers on Extra large or Large, never CDV', () => {
    const out = splitGas(['Nia', 'B'], { XL: 0, L: 1, CDV: 1 }, { [nameKey('Nia')]: { CDV: 9 }, [nameKey('B')]: { L: 9 } }, {}, ['Nia'])
    expect(out.Nia.type).toBe('L')
    expect(out.B.type).toBe('CDV')
  })
  it('warns when more drivers of a van type are rostered than that type has work blocks', () => {
    const r = buildNightRoster(inp, { fleet, history, lifetime: null, picks: { type: { 'Slow Sam': 'CDV', 'Middle Mo': 'CDV' }, van: {} } })
    expect(r.overByType.CDV).toBe(2)
    expect(r.warn.some((w) => /Too many CDV drivers: 2 rostered for 0 CDV work blocks/.test(w))).toBe(true)
    const ok = buildNightRoster(inp, { fleet, history, lifetime: null, picks: { type: {}, van: {} } })
    expect(Object.keys(ok.overByType)).toEqual([])
  })
  it('builds the Cortex helper hand-off: one row per work block, no sweepers or BUD', () => {
    const r = buildNightRoster(inp, { fleet, history, lifetime: null, picks: { type: { 'Middle Mo': 'Sweeper' }, van: {} } })
    const p = cortexPayload(r, 'DII5', '2026-12-18', (v) => ({ name: 'VAN ' + v, vanNo: v }), new Date('2026-12-17T23:00:00Z'))
    expect(p).toMatchObject({ app: 'brdz-roster', v: 1, station: 'DII5', date: '2026-12-18' })
    expect(p.rows.map((x) => x.driver)).not.toContain('Middle Mo')
    expect(p.rows.every((x) => ['EDV', 'XL', 'L', 'CDV', 'Gas', 'Nursery', 'ORE Driver'].includes(x.kind))).toBe(true)
    expect(p.rows.length).toBe(r.rows.filter((x) => ['EDV', 'XL', 'L', 'CDV'].includes(x.kind)).length)
    expect(p.rows.find((x) => x.kind === 'EDV')?.service).toMatch(/Electric/)
    expect(p.rows.every((x) => typeof x.nursery === 'boolean')).toBe(true)
  })
  it('treats a driver missing from Tenured Workforce DAs as under 30, and matches lifetime by transporter ID first', () => {
    const withTid: RosterInputs = { ...inp, drivers: inp.drivers.map((d) => (d.name === 'Slow Sam' ? { ...d, tid: 'A1B2' } : d)) }
    const lifetime = { 'tid:A1B2': 500, [nameKey('Slow Sam')]: 3, [nameKey('Middle Mo')]: 200, [nameKey('Fast Edv')]: 400, [nameKey('Fast Gas')]: 400, [nameKey('Nia Nursery')]: 300 }
    const r = buildNightRoster(withTid, { fleet, history, lifetime, picks: { type: {}, van: {} } })
    expect(r.rows.find((x) => x.name === 'Slow Sam')?.newDriver).toBe(false)
    expect(r.rows.find((x) => x.name === 'Newbie One')?.newDriver).toBe(true)
  })
  it('lets dispatch choose No van, and lists extra drivers instead of picking BUD at night', () => {
    const r = buildNightRoster(inp, { fleet, history, lifetime: null, picks: { type: {}, van: { 'Fast Edv': NO_VAN } } })
    const fe = r.rows.find((x) => x.name === 'Fast Edv')
    expect(fe?.vin4).toBe('')
    expect(fe?.vanFlag).toBe('')
    expect(r.rows.some((x) => x.kind === 'BUD')).toBe(false)
    expect(cortexList(r, (v) => v)).toContain('Extra drivers (' + extraDrivers(r).length + ')')
  })
  it('leaves Cycle 0 blocks (before 9:00 AM) out of the night roster counts', () => {
    const withSet: RosterInputs = { ...inp, countsByType: { EDV: 2, XL: 1, L: 7, CDV: 0 }, counts: { ...inp.counts, edv: 2, gas: 8 },
      routes: { set: [['Standard Parcel - Large Van', 'DRIVER', 460, 1, 0, 5], ['Standard Parcel - Large Van', 'DRIVER', 750, 1, 0, 2], ['Standard Parcel - Extra Large Van - US', 'DRIVER', 710, 1, 0, 1], ['Standard Parcel Electric - Rivian MEDIUM', 'DRIVER', 680, 1, 0, 2]] } }
    const r = buildNightRoster(withSet, { fleet, history, lifetime: null, picks: { type: {}, van: {} } })
    expect(r.needByType).toMatchObject({ EDV: 2, XL: 1, L: 2, CDV: 0 })
    expect(r.rows.filter((x) => x.kind === 'L').length).toBeLessThanOrEqual(2)
  })
  it('splits gas drivers by the van type they know best', () => {
    const out = splitGas(['A', 'B'], { XL: 1, L: 1, CDV: 0 }, { [nameKey('A')]: { L: 5 }, [nameKey('B')]: { XL: 2, L: 1 } }, {})
    expect(out.A.type).toBe('L')
    expect(out.B.type).toBe('XL')
  })
})

describe('first route (ORE) and trainers', () => {
  it('gives a first-timer a Large / XL block and keeps the Training-shift trainer off the routes', () => {
    const lifetime = { [nameKey('Fast Edv')]: 400, [nameKey('Fast Gas')]: 400, [nameKey('Middle Mo')]: 200, [nameKey('Slow Sam')]: 300, [nameKey('Tina Trainer')]: 500 }
    const r = buildNightRoster({ ...inp, drivers: [
      drv('Fred First', { last: null, pace: { EDV: { avg: -50, n: 1 } } }),
      drv('Tina Trainer', { block: 'ORE', shift: 'Training', last: { date: '2026-12-15', group: 'Gas' } }),
      drv('Fast Edv', { last: { date: '2026-12-15', group: 'EDV' } }),
      drv('Fast Gas', { last: { date: '2026-12-15', group: 'Gas' } }),
      drv('Middle Mo', { last: { date: '2026-12-15', group: 'Gas' } }),
      drv('Slow Sam', { last: { date: '2026-12-15', group: 'Gas' } }),
    ] }, { fleet, history, lifetime, picks: { type: {}, van: {} } })
    const row = (n: string) => r.rows.find((x) => x.name === n)!
    expect(['XL', 'L']).toContain(row('Fred First').kind)
    expect(row('Fred First').firstRoute).toBe(true)
    expect(row('Fred First').nursery).toBe(false)
    expect(row('Fred First').why).toMatch(/^First route/)
    expect(row('Tina Trainer').kind).toBe('ORE Trainer')
    expect(r.warn.join(' ')).not.toMatch(/trainer/i)
  })
  it('warns when first-timers outnumber trainers', () => {
    const r = buildNightRoster({ ...inp, drivers: [drv('Fred First', { last: null })] }, { fleet, history, lifetime: {}, picks: { type: {}, van: {} } })
    expect(r.warn.join(' ')).toMatch(/1 first-route driver .* 0 trainers/)
  })
})

describe('DII4 Cycle 0 drivers on a plain Driver shift', () => {
  it('never rosters a 7:40 AM Driver shift on Cycle 1', () => {
    const r = buildNightRoster({ ...inp, drivers: [...inp.drivers, drv('Early Ed', { shift: 'Driver • 7:40 AM • 10h', start: '7:40 AM', last: { date: '2026-12-15', group: 'Gas' } })] }, { fleet, history, lifetime: null, picks: { type: {}, van: {} } })
    expect(r.rows.find((x) => x.name === 'Early Ed')?.kind).toBe('C0')
  })
})
