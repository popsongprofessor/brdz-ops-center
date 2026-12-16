import { describe, expect, it } from 'vitest'
import { buildRequests, buildSnap, ensureSignature, fillTemplate, firstName, nameKey, textInfo } from './logic'

describe('driver names', () => {
  it('keys on first and last name and drops suffixes', () => {
    expect(nameKey('José Alvarez Jr.')).toBe('jose|alvarez')
    expect(firstName('A. J. Smith')).toBe('A. J.')
    expect(firstName('Ada Lovelace')).toBe('Ada')
  })
})

describe('buildSnap', () => {
  it('pads short VINs and splits the lists', () => {
    const snap = buildSnap(
      { check_id: 'C1', station: 'DII4', date: '2026-12-12', status: 'ok', trigger: 'auto', checked_local: '11:30 AM', pre_trips: '2', over90: '1', under90: '1', unavailable: '0', routes: '2', route_drivers_inspected: '2', sweepers: '0', not_inspected: '0', row_count: '2' },
      [
        { check_id: 'C1', list: 'under90', name: 'Ada Lovelace', vin4: '12', seconds: '40', route_code: 'CX1', sweeper: 'false' },
        { check_id: 'C1', list: 'passed', name: 'Bea Ng', vin4: '9999', seconds: '120', route_code: 'CX2', sweeper: 'false' },
        { check_id: 'other', list: 'under90', name: 'Skip', vin4: '1', seconds: '1', route_code: 'CX9' },
      ],
    )
    expect(snap.under90[0]?.vin4).toBe('0012')
    expect(snap.passed).toHaveLength(1)
    expect(snap.rowsFound).toBe(2)
  })
})

describe('text gating', () => {
  const now = Date.UTC(2026, 11, 12, 18, 0, 0)
  it('expires an unanswered request and blocks a second text inside 30 minutes', () => {
    const queued = buildRequests(
      [{ request_id: 'T1', type: 'text', station: 'DII4', driver_name: 'Ada Lovelace', route_code: 'CX1', client_epoch: String(now - 25 * 60000) }],
      [],
      'DII4',
      'America/Chicago',
      now,
    )
    expect(queued[0]?.state).toBe('expired')
    const sent = buildRequests(
      [{ request_id: 'T2', type: 'text', station: 'DII4', driver_name: 'Ada Lovelace', route_code: 'CX1', client_epoch: String(now - 5 * 60000) }],
      [{ request_id: 'T2', status: 'sent', status_at_iso: new Date(now - 5 * 60000).toISOString(), detail: '' }],
      'DII4',
      'America/Chicago',
      now,
    )
    expect(textInfo(sent, 'Ada Lovelace', 'CX1', true, now).block).toMatch(/less than 30/)
    expect(textInfo(sent, 'Sweeper Sam', '', true, now).block).toMatch(/Sweeper/)
  })

  it('fills the under-90 template and keeps the signature', () => {
    const text = fillTemplate('under90', { name: 'Ada Lovelace', vin4: '1234', seconds: 40, routeCode: 'CX1', routeId: '', sweeper: false, startedLocal: '' })
    expect(text).toContain('Ada')
    expect(text).toContain('40 seconds')
    expect(ensureSignature('Hello there team')).toMatch(/BRDZ Robot$/)
    expect(ensureSignature(text)).toBe(text)
  })
})
