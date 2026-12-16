import { describe, expect, it } from 'vitest'
import { applyOverride, choicesFor, fleetFromRows, recommend, routeRule, routesFromSnapshot, vanType, type VaFleetVan, type VaRouteInput } from './engine'
import { ovKey, pruneOldOverrides, saveOverrides } from './storage'

const edv = (vin4: string, name: string, extra: Partial<VaFleetVan> = {}): VaFleetVan => ({
  vin4, name, type: 'EDV', grounded: false, lastResort: false, unavailable: false, status: 'Operational', vin: '', ...extra,
})

describe('van type and route rules', () => {
  it('reads Cortex service types and nursery rules', () => {
    expect(vanType('Rivian EDV')).toBe('EDV')
    expect(vanType('Extra Large')).toBe('XL')
    expect(vanType('Large Van')).toBe('L')
    expect(vanType('Custom Delivery')).toBe('CDV')
    expect(routeRule({ code: 'TX1', svc: 'EDV' }).kind).toBe('CYCLE0')
    expect(routeRule({ code: 'CX1', svc: 'On-Road Experience' }).label).toBe('On-Road Experience (nursery)')
    expect(routeRule({ code: 'CX1', svc: 'Standard', nurseryLevel: 2 }).allowed).toEqual(['XL', 'L'])
    expect(routesFromSnapshot({ routes: [{ code: 'TX9', driver: 'Skip' }, { code: 'CX1', driver: 'Ada', transporterIds: ['t1'], svc: 'EDV' }] })).toEqual([
      { code: 'CX1', driver: 'Ada', tid: 't1', svc: 'EDV', nurseryLevel: 0 },
    ])
  })
})

describe('recommend', () => {
  const today = '2026-12-12'
  it('gives the most-driven compliant van and breaks ties by run count', () => {
    const routes: VaRouteInput[] = [
      { code: 'CX1', driver: 'Ada Lovelace', tid: 'T1', svc: 'EDV', nurseryLevel: 0 },
      { code: 'CX2', driver: 'Bea Ng', tid: 'T2', svc: 'EDV', nurseryLevel: 0 },
    ]
    const result = recommend({
      today,
      routes,
      fleet: [edv('1111', 'Alpha'), edv('2222', 'Beta')],
      history: [
        { date: '2026-12-01', tid: 'T1', name: 'Ada Lovelace', vin4: '1111' },
        { date: '2026-12-02', tid: 'T1', name: 'Ada Lovelace', vin4: '1111' },
        { date: '2026-12-03', tid: 'T1', name: 'Ada Lovelace', vin4: '1111' },
        { date: '2026-12-04', tid: 'T1', name: 'Ada Lovelace', vin4: '1111' },
        { date: '2026-12-05', tid: 'T1', name: 'Ada Lovelace', vin4: '1111' },
        { date: '2026-12-01', tid: 'T2', name: 'Bea Ng', vin4: '1111' },
        { date: '2026-12-02', tid: 'T2', name: 'Bea Ng', vin4: '1111' },
        { date: '2026-12-03', tid: 'T2', name: 'Bea Ng', vin4: '2222' },
      ],
    })
    const ada = result.rows.find((r) => r.code === 'CX1')
    const bea = result.rows.find((r) => r.code === 'CX2')
    expect(ada?.vin4).toBe('1111')
    expect(ada?.kind).toBe('top')
    expect(bea?.vin4).toBe('2222')
    expect(bea?.kind).toBe('fallback')
  })

  it('skips a grounded van and moves a flexible route off a scarce type', () => {
    const result = recommend({
      today,
      routes: [
        { code: 'CXN', driver: 'Nia', tid: 'TN', svc: 'Nursery', nurseryLevel: 1 },
        { code: 'CXL', driver: 'Lee', tid: 'TL', svc: 'Extra Large', nurseryLevel: 0 },
      ],
      fleet: [
        { vin4: '1111', name: 'XL One', type: 'XL', grounded: false, lastResort: false, unavailable: false, status: 'Operational', vin: '' },
        { vin4: '2222', name: 'L One', type: 'L', grounded: false, lastResort: false, unavailable: false, status: 'Operational', vin: '' },
        { vin4: '3333', name: 'XL Down', type: 'XL', grounded: true, lastResort: false, unavailable: false, status: 'Grounded', vin: '' },
      ],
      history: [
        { date: '2026-12-01', tid: 'TN', name: 'Nia', vin4: '1111' },
        { date: '2026-12-02', tid: 'TN', name: 'Nia', vin4: '1111' },
        { date: '2026-12-03', tid: 'TN', name: 'Nia', vin4: '1111' },
        { date: '2026-12-04', tid: 'TN', name: 'Nia', vin4: '1111' },
        { date: '2026-12-05', tid: 'TN', name: 'Nia', vin4: '1111' },
      ],
    })
    expect(result.rows.find((r) => r.code === 'CXL')?.vin4).toBe('1111')
    expect(result.rows.find((r) => r.code === 'CXN')?.vin4).toBe('2222')
    expect(result.rows.find((r) => r.code === 'CXN')?.movedFor).toBe('CXL')
  })

  it('uses a Last Resort van only after normal vans are taken', () => {
    const result = recommend({
      today,
      routes: [{ code: 'CX1', driver: 'Ada', tid: 'T1', svc: 'EDV', nurseryLevel: 0 }],
      fleet: [edv('9999', 'Spare', { lastResort: true })],
      history: [{ date: '2026-12-01', tid: 'T1', name: 'Ada', vin4: '9999' }],
    })
    expect(result.rows[0]?.kind).toBe('lastResort')
  })
})

describe('overrides', () => {
  it('blanks the driver who loses the van and rejects a grounded pick', () => {
    const result = recommend({
      today: '2026-12-12',
      routes: [
        { code: 'CX1', driver: 'Ada', tid: 'T1', svc: 'EDV', nurseryLevel: 0 },
        { code: 'CX2', driver: 'Bea', tid: 'T2', svc: 'EDV', nurseryLevel: 0 },
      ],
      fleet: [edv('1111', 'Alpha'), edv('2222', 'Beta', { grounded: true })],
      history: [
        { date: '2026-12-01', tid: 'T1', name: 'Ada', vin4: '1111' },
        { date: '2026-12-02', tid: 'T1', name: 'Ada', vin4: '1111' },
        { date: '2026-12-03', tid: 'T1', name: 'Ada', vin4: '1111' },
        { date: '2026-12-04', tid: 'T2', name: 'Bea', vin4: '1111' },
      ],
    })
    const moved = applyOverride(result, 'CX2', '1111')
    expect(moved.blanked?.code).toBe('CX1')
    expect(result.rows.find((r) => r.code === 'CX2')?.kind).toBe('override')
    expect(result.rows.find((r) => r.code === 'CX1')?.kind).toBe('conflictBlank')
    expect(applyOverride(result, 'CX2', '2222').error).toMatch(/grounded/)
    expect(choicesFor(result, 'CX2').find((c) => c.vin4 === '2222')?.disabled).toBe(true)
  })
})

describe('fleet rows and stored overrides', () => {
  it('reads the Fleet tab and drops yesterday’s browser overrides', () => {
    const fleet = fleetFromRows([
      { station: 'DII4', vin4: '1234', van_name: 'Van A', van_type: 'EDV', grounded: 'TRUE', cortex_status: 'GROUNDED', last_resort: 'FALSE', unavailable: 'FALSE' },
      { station: 'DII5', vin4: '9999', van_name: 'Other', van_type: 'L', grounded: 'FALSE', last_resort: 'FALSE', unavailable: 'FALSE' },
    ], 'DII4')
    expect(fleet).toHaveLength(1)
    expect(fleet[0]?.grounded).toBe(true)
    expect(fleet[0]?.status).toContain('Cortex')
    saveOverrides('DII4', '2020-01-01', [{ code: 'CX1', vin4: '1234', at: 1 }])
    saveOverrides('DII4', '2099-01-01', [{ code: 'CX2', vin4: '1234', at: 2 }])
    pruneOldOverrides(Date.UTC(2026, 11, 12, 18, 0, 0))
    expect(localStorage.getItem(ovKey('DII4', '2020-01-01'))).toBeNull()
  })
})
