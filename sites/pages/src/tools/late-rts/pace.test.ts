// @ts-expect-error the app tsconfig has no node types; vitest runs this file in node
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { driverKey, driverText, guardFor, isBehind, reasonsFor, type PaceRowX } from './pace'

// the shared rules the collector's sender uses (CommonJS/UMD, loaded as-is)
const SHARED = '../../../../squarespace-blocks/ops-center-build/pace-check/src/pc-shared.js'
type Shared = { driverText: (r: unknown, o?: unknown) => string; driverKey: (r: unknown) => string; isBehind: (r: unknown) => boolean }
const PC = createRequire(import.meta.url)(SHARED) as Shared

const row: PaceRowX = {
  code: 'CX12', status: 'flag', reason: 'slowLate', done: 80, total: 160, pace: 82, behind: 40, lateStart: true, lateMin: 22, projOut: 20 * 60 + 15, over: 75,
  limit: 19 * 60, sph: 14.2, planSph: 17.4, paceBasis: 'last 90 min', needSph: 19.1, firstStopDone: true, firstStopAct: 11 * 60 + 2, firstStopPlan: 10 * 60 + 40,
  gaps: { count: 2, lostMin: 31, longestMin: 28, longestAt: 14 * 60, stalledMin: 0 },
  drivers: [{ name: 'Ann Baker', role: 'Primary', tid: 'A1' }, { name: 'Cal D', role: 'Helper', tid: 'C2' }], primary: 'Ann Baker',
}

describe('late-rts pace', () => {
  it('matches the shared sender rules word for word', () => {
    expect(driverText(row, 'ET', '4:30 PM')).toBe(PC.driverText({ ...row, station: 'DII5' }, { asOfTxt: '4:30 PM' }))
    expect(driverKey('DII5', row)).toBe(PC.driverKey({ ...row, station: 'DII5' }))
    expect(isBehind(row)).toBe(PC.isBehind(row))
  })
  it('never treats a finished route or a small overrun as behind', () => {
    expect(isBehind(row)).toBe(true)
    expect(isBehind({ ...row, finished: true })).toBe(false)
    expect(isBehind({ ...row, status: 'done' })).toBe(false)
    expect(isBehind({ ...row, over: 45 })).toBe(false)
    expect(reasonsFor(row).map((x) => x.key)).toEqual(['pace', 'gaps', 'late'])
  })
  it('blocks a second text within 2 hours', () => {
    const now = Date.parse('2026-12-18T21:00:00Z')
    const t = { request_id: 'P1', station: 'DII5', date: '2026-12-18', route: 'CX12', driver_key: 'DII5|T:A1', status: 'sent', at: now - 30 * 60000, why: '' }
    expect(guardFor([t], 'DII5|T:A1', now).blocked).toBe(true)
    expect(guardFor([t], 'DII5|T:A1', now + 91 * 60000).blocked).toBe(false)
    expect(guardFor([{ ...t, status: 'no_phone', why: 'no personal phone on file' }], 'DII5|T:A1', now).blocked).toBe(false)
  })
})
