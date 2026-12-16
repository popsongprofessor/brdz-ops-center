import { describe, expect, it } from 'vitest'
import { normDate, num, parseCsv, rowsToObjects } from './csv'

describe('parseCsv', () => {
  it('parses quotes, escaped quotes, and a BOM', () => {
    const rows = parseCsv('\uFEFF"a,b","say ""hi""",c\r\n1,2,3\n')
    expect(rows).toEqual([['a,b', 'say "hi"', 'c'], ['1', '2', '3']])
  })
})

describe('rowsToObjects', () => {
  it('lowercases headers and keeps blanks', () => {
    expect(rowsToObjects([['Name', 'VIN4'], ['Ada', '']])).toEqual([{ name: 'Ada', vin4: '' }])
  })
})

describe('num and normDate', () => {
  it('parses numbers and both date shapes', () => {
    expect(num('1,250')).toBe(1250)
    expect(num('n/a')).toBeNull()
    expect(normDate('12/6/2026')).toBe('2026-12-06')
    expect(normDate('2026-12-6')).toBe('2026-12-06')
    expect(normDate('nope')).toBe('')
  })
})
