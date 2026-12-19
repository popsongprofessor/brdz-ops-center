import { describe, expect, it } from 'vitest'
import { dayOpsFrom } from './dayops'

describe('day-of-ops rows', () => {
  const rows: Record<string, string>[] = [
    { station: 'DII5', date: '2026-12-18', route: 'CX296', wave: '11:20', pad: 'Y', postedat: '2026-12-18T13:45:00Z', file: 'BRDZ_Sendout_2026-12-18.xlsx' },
    { station: 'DII5', date: '2026-12-18', route: 'CX356', wave: '11:50', pad: 'Z', postedat: '2026-12-18T13:45:00Z', file: 'BRDZ_Sendout_2026-12-18.xlsx' },
    { station: 'DII5', date: '2026-12-18', route: 'TX100', wave: '07:40', pad: 'Z', postedat: '2026-12-18T08:00:00Z', file: 'BRDZ_C0-Info_2026-12-18.xlsx' },
    { station: 'DII4', date: '2026-12-18', route: 'CX186', wave: '12:05', pad: 'ORANGE' },
  ]
  it('gives each route its wave and each wave its pad', () => {
    const d = dayOpsFrom(rows, 'DII5', '2026-12-18')!
    expect(d.waveOf.CX296).toBe('11:20 AM')
    expect(d.waveOf.TX100).toBe('7:40 AM')
    expect(d.pads['11:50 AM']).toBe('Z')
    expect(d.file).toBe('BRDZ_Sendout_2026-12-18.xlsx')
    expect(d.routes).toBe(3)
  })
  it('is empty for another day', () => { expect(dayOpsFrom(rows, 'DII5', '2026-12-19')).toBeNull() })
})
