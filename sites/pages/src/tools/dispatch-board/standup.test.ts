import { describe, expect, it } from 'vitest'
import { buildStandup, normTime, STANDUP_DEFAULTS, standupFor, standupText } from './standup'

describe('stand-up times', () => {
  it('maps DII5 waves to their stand-up', () => {
    expect(standupFor('12:05 PM', STANDUP_DEFAULTS.DII5)).toBe('11:40 AM')
    expect(standupFor('11:45AM', STANDUP_DEFAULTS.DII5)).toBe('11:15 AM')
    expect(standupFor('11:20 am', STANDUP_DEFAULTS.DII5)).toBe('10:50 AM')
  })
  it('sends all three DII4 waves to 11:40', () => {
    for (const w of ['12:00 PM', '12:05 PM', '12:10 PM']) expect(standupFor(w, STANDUP_DEFAULTS.DII4)).toBe('11:40 AM')
  })
  it('normalizes times', () => { expect(normTime('9:5 AM')).toBe('9:5 AM'); expect(normTime('12.10PM')).toBe('12:10 PM') })
  it('groups routes by stand-up, earliest first, and flags waves with no time', () => {
    const s = buildStandup([
      { code: 'CX2', wave: '12:10 PM', pad: 'Y', driver: 'Bo', van: '' },
      { code: 'CX1', wave: '11:40 AM', pad: 'X', driver: 'Al', van: '' },
      { code: 'CX3', wave: '1:00 PM', pad: '', driver: 'Cy', van: '' },
      { code: 'CX4', wave: '', pad: '', driver: 'Di', van: '' },
    ], STANDUP_DEFAULTS.DII5)
    expect(s.groups.map((g) => g.standup)).toEqual(['11:15 AM', '11:40 AM', 'Not set'])
    expect(s.noTable).toEqual(['1:00 PM'])
    expect(s.noWave).toEqual(['CX4'])
    const text = standupText('DII5', 'Dec 17', s)
    expect(text).toContain('**11:15 AM stand-up**\nAl · CX1 · X')
    expect(text).not.toMatch(/11:40 AM ·|12:10 PM|1:00 PM|waves/i)
  })
})
