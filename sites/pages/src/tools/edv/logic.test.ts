import { describe, expect, it, vi } from 'vitest'
import { latestFromCsv, milesColor } from './logic'
import { spread } from './spread'

describe('EDV snapshot pick', () => {
  it('keeps the highest revision for today', () => {
    const older = JSON.stringify({ status: 'ok', date: '2026-12-12', station: 'DII4', revision: 1, stats: { n: 1, lo: 10, hi: 10, avg: 10 }, routes: [] })
    const newer = JSON.stringify({ status: 'ok', date: '2026-12-12', station: 'DII4', revision: 2, stats: { n: 2, lo: 8, hi: 40, avg: 20 }, routes: [] })
    const csv = `date,revision,builtat,json\n2026-12-12,1,2026-12-12T10:00:00Z,"${older.replace(/"/g, '""')}"\n2026-12-12,2,2026-12-12T11:00:00Z,"${newer.replace(/"/g, '""')}"\n`
    expect(latestFromCsv(csv, '2026-12-12')?.revision).toBe(2)
    expect(latestFromCsv(csv, '2026-12-11')).toBeNull()
  })
})

describe('miles color', () => {
  it('runs from blue to red', () => {
    expect(milesColor(10, 10, 50)).toBe('rgb(0,96,255)')
    expect(milesColor(50, 10, 50)).toBe('rgb(224,0,0)')
  })
})

describe('label spread', () => {
  it('separates stacked labels', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { overlaps, labels } = spread([{ x: 200, y: 200 }, { x: 200, y: 200 }, { x: 210, y: 200 }], 500, 400, null)
    expect(overlaps).toBe(0)
    expect(labels).toHaveLength(3)
  })
})
