import { describe, expect, it } from 'vitest'
import { lrAreaName, lrSwaps, marginColor, plannedView, refreshBlock, refreshRequests, unpackSnap, type LrRoute, type LrSnap } from './logic'

describe('clock-out colors', () => {
  it('uses green through black on the published stops', () => {
    expect(marginColor(120)).toBe('#15803d')
    expect(marginColor(90)).toBe('#15803d')
    expect(marginColor(0)).toBe('#84cc16')
    expect(marginColor(45)).toBe('#4da62a')
    expect(marginColor(-30)).toBe('#facc15')
    expect(marginColor(-60)).toBe('#dc2626')
    expect(marginColor(-90)).toBe('#111111')
    expect(marginColor(-200)).toBe('#111111')
    expect(marginColor(null)).toBe('#8a8a8a')
    expect(marginColor(-1)).not.toBe('#84cc16')
  })
})

describe('planned view', () => {
  it('removes the scorecard adjustment from the projection', () => {
    const snap: LrSnap = {
      status: 'ok', station: 'DII4', date: '2026-12-12', pulledAt: 1,
      summary: { cxRoutes: 1, high: 1, watch: 0, avgRoutedMin: 100 },
      recs: {},
      routes: [{
        code: 'CX1', margin: -20, risk: 'high', reasons: [], projOut: 1_000_000, limit: 1_000_000 - 20 * 60000,
        hist: { effAdj: 15 }, addon: false, transporterIds: ['T1'],
      }],
    }
    const planned = plannedView(snap)
    expect(planned.routes[0]?.paceAdjMin).toBe(15)
    expect(planned.routes[0]?.projOut).toBe(1_000_000 - 15 * 60000)
    expect(planned.routes[0]?.margin).toBe(-5)
    expect(planned.summary.high).toBe(1)
  })
})

describe('swaps and areas', () => {
  it('pairs two same-wave routes when the swap gains 10 minutes', () => {
    const clockIn = 1_000_000
    const limit = clockIn + 600 * 60000
    const base = { addon: false, nurseryLevel: 0, transporterIds: ['T'], dep: 1000, blockKnown: true, blockHrs: 10, svc: 'EDV', clockIn, limit, reasons: [], risk: 'ok', lat: 41.47, lng: -87.06 }
    const routes: LrRoute[] = [
      { ...base, code: 'CX1', driver: 'Ada', margin: -10, routedMin: 400 },
      { ...base, code: 'CX2', driver: 'Bea', margin: 80, routedMin: 200, transporterIds: ['U'] },
    ]
    const swaps = lrSwaps(routes)
    expect(swaps).toHaveLength(1)
    expect(swaps[0]?.swap).toEqual(['CX1', 'CX2'])
    expect(lrAreaName({ lat: 41.47, lng: -87.06 })).toBe('Valparaiso')
  })
})

describe('refresh requests', () => {
  const now = Date.UTC(2026, 11, 12, 20, 0, 0)
  it('expires a refresh that sat in the queue', () => {
    const rows = refreshRequests(
      [{ request_id: 'R1', type: 'refresh', station: 'DII4', mode: 'live', client_epoch: String(now - 50 * 60000) }],
      [],
      'DII4',
      '2026-12-12',
      now,
    )
    expect(rows[0]?.status).toBe('expired')
  })

  it('refuses a refresh inside 10 minutes and outside on-road hours', () => {
    expect(refreshBlock('DII4', now, now - 3 * 60000, null, 14 * 60, 'America/Chicago')).toMatch(/Updated 3 min ago/)
    expect(refreshBlock('DII5', now, 0, null, 8 * 60, 'America/New_York')).toMatch(/on-road hours/)
  })
})

describe('unpackSnap', () => {
  it('joins split JSON parts', () => {
    const snap = unpackSnap({ parts: '2', json1: '{"status":"ok","routes":', json2: '[]}' }, 'DII4', '2026-12-12', 'pre')
    expect(snap?.status).toBe('ok')
    expect(unpackSnap({ parts: '1', json1: '{' }, 'DII4', '2026-12-12', 'pre')?.reason).toBe('stored data unreadable')
  })
})
