import { describe, expect, it } from 'vitest'
import { matchVan, parseCortexRead, planRefresh } from './cortex-refresh'
import type { VaFleetVan, VaRow } from '../van-affinity/engine'

const van = (vin4: string, name: string, vanNo = ''): VaFleetVan => ({ vin4, name, type: 'EDV', grounded: false, lastResort: false, unavailable: false, status: '', vin: '', vanNo })
const fleet = [van('0191', 'ARROW', '9'), van('0130', 'TITAN', '41'), van('0007', '#0007', '43'), van('0295', 'KNIGHT', '11')]
const row = (code: string, vin4 = '', driver = '') => ({ code, driver, vin4 } as unknown as VaRow)

describe('Step 4 refresh from Cortex', () => {
  it('matches Cortex van labels by VIN, then name, then number', () => {
    expect(matchVan('#9 ARROW - 0191 - EDV', fleet)?.vin4).toBe('0191')
    expect(matchVan('TITAN_0130_EDV', fleet)?.vin4).toBe('0130')
    expect(matchVan('#11 KNIGHT', fleet)?.vin4).toBe('0295')
    expect(matchVan('#41 BUCKET - 0366 - ELEMENT', fleet)).toBeNull()   // other station's van: no match even though #41 is TITAN's number
    expect(matchVan('lm_aaid_3838ae55', fleet)).toBeNull()
  })
  it('fills drivers and vans; a route with no van in Cortex keeps the board van', () => {
    const read = parseCortexRead(JSON.stringify({ app: 'brdz-cortex-read', station: 'DII4', date: '2026-12-22', at: 1, rows: [
      { code: 'cx180', drivers: ['Amazzen Hayes'], van: 'TITAN_0130_EDV' },
      { code: 'CX181', drivers: ['Ana Alpha', 'Ben Beta'], van: '' },
      { code: 'CX182', drivers: [], van: 'lm_aaid_x' },
      { code: 'CX999', drivers: ['Zed'], van: '' }] }))!
    const p = planRefresh(read, [row('CX180', '0191'), row('CX181', '0295'), row('CX182')], fleet)
    expect(p.drivers).toEqual({ CX180: 'Amazzen Hayes', CX181: 'Ana Alpha + Ben Beta' })
    expect(p.vans).toEqual({ CX180: '0130' })
    expect(p.keptVan).toEqual(['CX181'])
    expect(p.unknownVan).toEqual([{ code: 'CX182', van: 'lm_aaid_x' }])
    expect(p.noDriver).toEqual(['CX182'])
    expect(p.notOnBoard).toEqual(['CX999'])
  })
  it('rejects anything that is not a Cortex read', () => {
    expect(parseCortexRead('{"app":"brdz-roster","rows":[]}')).toBeNull()
    expect(parseCortexRead('hello')).toBeNull()
  })
})
