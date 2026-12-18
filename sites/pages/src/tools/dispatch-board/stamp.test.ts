import { describe, expect, it } from 'vitest'
import { BoardStamp } from './stamp'

describe('route sheet stamp', () => {
  it('knows the DII4 pads by wave, 12:00 green included', () => {
    const p = BoardStamp.padsFor('DII4', ['12:00 PM', '12:05 PM', '12:10 PM'])
    expect([p['12:00 PM'].pad, p['12:05 PM'].pad, p['12:10 PM'].pad]).toEqual(['GREEN', 'ORANGE', 'BLUE'])
  })
  it('prints van number + name and the last 4 of the VIN', () => {
    const f = BoardStamp.stampFields({ driver: 'Al B', van: 'KING', vanNo: '10', vin4: '8847', vin: '1FTBW3XG0LKA48847' }, { wave: '12:05 PM', pad: 'ORANGE' })
    expect(f).toMatchObject({ driver: 'Al B', van: '#10 KING', vin: '8847', wave: '12:05 PM', pad: 'ORANGE' })
  })
  it('lets dispatch override a pad and reports each route wave', () => {
    const plan = [{ page: 1, action: 'stamp', code: 'CX1', continued: false, wave: '12:05 PM', station: 'DII5', date: '2026-12-17' }]
    const m = BoardStamp.match(plan, { CX1: { code: 'CX1', driver: 'Al', van: 'KING', vanNo: '', vin4: '8847', vin: '' } }, 'DII5', { padOverrides: { '12:05 PM': 'z' } })
    expect(m.pads['12:05 PM'].pad).toBe('Z')
    expect(m.stamps[0].fields.pad).toBe('Z')
    expect(m.waveOf).toEqual({ CX1: '12:05 PM' })
  })
})
