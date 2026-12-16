import { describe, expect, it } from 'vitest'
import { dayIn, fmtTime, localMinutes, parseTime } from './time'
import { noRouteDay } from './holidays'
import { pathFromLegacyHash } from './hash'

describe('station time', () => {
  it('converts a UTC instant into Chicago and New York', () => {
    const at = Date.UTC(2026, 11, 12, 18, 0, 0)
    expect(dayIn(at, 'America/Chicago')).toBe('2026-12-12')
    expect(localMinutes(at, 'America/Chicago')).toBe(12 * 60)
    expect(localMinutes(at, 'America/New_York')).toBe(13 * 60)
  })
})

describe('clock parsing', () => {
  it('reads 12-hour and 24-hour times', () => {
    expect(parseTime('8:30 AM')).toBe(8 * 60 + 30)
    expect(parseTime('12:05 AM')).toBe(5)
    expect(parseTime('1:15 PM')).toBe(13 * 60 + 15)
    expect(parseTime('13:05')).toBe(13 * 60 + 5)
    expect(fmtTime(8 * 60 + 30, '')).toBe('8:30 AM')
  })
})

describe('noRouteDay', () => {
  it('names the fixed holidays and Thanksgiving 2026', () => {
    expect(noRouteDay('2026-12-25')).toBe('Christmas Day')
    expect(noRouteDay('2026-12-26')).toBe('the day after Christmas')
    expect(noRouteDay('2026-07-04')).toBe('Independence Day')
    expect(noRouteDay('2026-01-01')).toBe("New Year's Day")
    expect(noRouteDay('2026-11-26')).toBe('Thanksgiving Day')
    expect(noRouteDay('2026-12-12')).toBe('')
  })
})

describe('pathFromLegacyHash', () => {
  it('turns Squarespace hash routes into app paths', () => {
    expect(pathFromLegacyHash('#/dispatch/dvic')).toBe('/dispatch/dvic')
    expect(pathFromLegacyHash('#/')).toBe('/')
    expect(pathFromLegacyHash('#/dispatch/')).toBe('/dispatch')
    expect(pathFromLegacyHash('')).toBeNull()
  })
})
