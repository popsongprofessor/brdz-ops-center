import { describe, expect, it } from 'vitest'
import { LLEngine as L } from './love-letter/engine'
import { VAOverlay as O } from './van-affinity/overlay'
import { PaveCore as P } from './pave/core'
import { VP } from './van-planning/engine'
import { computeOffers, defaultStation, phaseOffers, phaseTrainees } from './offers/math'
import { termMatches, termScore } from './hr/match'
import { filterPace, lateText, paceCounts, type PaceRow } from './pace/logic'

describe('love letter', () => {
  it('builds the First letter and flags a missing required field', () => {
    const text = L.buildFirst({ routes: '25', c0: '2', sweeps: '1', vto: '0', buds: '0', pickups: '4', hub: '3', lastVan: '9:10 AM' }, '2026-12-12')
    expect(text).toContain('**First Love Letter + December 12th, 2026**')
    expect(text).toContain('NO VTO/BUD SPOTS GIVEN')
    expect(L.missing('First', { routes: '25' })).toContain('C0 (cycle 0)')
    expect(L.behindMinutes('8:00 PM', '9:10 PM')).toBe(70)
    expect(L.isPoorPace(61)).toBe(true)
    expect(L.isPoorPace(60)).toBe(false)
    expect(L.splitPace('Ada (1h 10m)\nBea (20m)').dropped).toContain('Bea (20m)')
  })
})

describe('route sheet overlay', () => {
  it('plans continuation pages and refuses a station mismatch', () => {
    const parsed = [
      { blank: false, code: 'CX101', station: 'DII4', date: '2026-12-12' },
      { blank: false, code: '' },
      { blank: true },
    ]
    const plan = O.planPages(parsed)
    expect(plan[1].action).toBe('stamp')
    expect(plan[1].continued).toBe(true)
    const matched = O.match(plan, { CX101: { code: 'CX101', driver: 'Ada', van: 'Van A', vin4: '1234', vin: '' } }, 'DII5')
    expect(matched.stationMismatch).toBe('DII4')
    expect(matched.stamps).toHaveLength(2)
    expect(O.stampFields({ driver: '', van: '', vin: '', vin4: '' }).driver).toBe('NO DRIVER')
  })
})

describe('offer forecast and HR matching', () => {
  it('phases trainees and caps suggested offers', () => {
    expect(phaseTrainees(0)).toBe(0)
    expect(phaseTrainees(1)).toBe(0.5)
    expect(phaseOffers(2)).toBe(0.5)
    const station = defaultStation('DII4')
    station.weeks['2026-12-06'] = { routes: 200 }
    station.weeks['2027-01-03'] = { routes: 200 }
    const rows = computeOffers(station, new Date(2026, 11, 8))
    expect(rows[0]?.key).toBe('2026-12-06')
    expect(rows.every((row) => row.offers <= 15)).toBe(true)
  })

  it('scores an exact driver name as 1', () => {
    expect(termScore('Ada Lovelace', 'Ada Lovelace')).toBe(1)
    expect(termMatches('ada', [{ name: 'Ada Lovelace' }, { name: 'Bea Ng' }])[0]?.name).toBe('Ada Lovelace')
  })
})

describe('pace check and PAVE grades', () => {
  it('counts reasons and filters the watch list', () => {
    const rows: PaceRow[] = [
      { code: 'CX1', status: 'flag', reason: 'slow', done: 20, total: 40, pace: 80, behind: 10, lateMin: 0, projOut: 600, over: 12 },
      { code: 'CX2', status: 'watch', reason: 'late', done: 20, total: 40, pace: 100, behind: 0, lateMin: 4, lateStart: false, projOut: 500, over: -10 },
    ]
    expect(paceCounts(rows).counts.slow).toBe(1)
    expect(filterPace(paceCounts(rows).flagged, paceCounts(rows).watch, 'watch')).toHaveLength(1)
    expect(lateText(rows[1]!)).toBe('4 min (ok)')
  })

  it('grades FCS with the SOP bands and priority cap', () => {
    expect(P.gradeFromFcs(2)).toBe(5)
    expect(P.grade(12, false)).toBe(3)
    expect(P.grade(2, true)).toBe(2)
    expect(P.isFair(3)).toBe(true)
    expect(P.isFair(2)).toBe(false)
    expect(VP.canSave(3, 3)).toBe(true)
    expect(VP.canSave(2, 3)).toBe(false)
  })
})
