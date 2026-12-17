import { describe, expect, it } from 'vitest'
import { buildStandup, normTime, STANDUP_DEFAULTS, standupFor, standupLines, standupText } from './standup'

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
    expect(text.split('\n').slice(2)).toEqual(['Al · 11:15 AM · No van', 'Bo · 11:40 AM · No van', 'Cy · Not set · No van'])
    expect(text).not.toMatch(/CX\d|12:10 PM|\bX\b|\bY\b|waves/i)
  })
  it('lists drivers A to Z with stand-up time and van only', () => {
    const s = buildStandup([
      { code: 'CX9', wave: '12:05 PM', pad: 'X', driver: 'zoe Lane', van: '#4 KING' },
      { code: 'CX8', wave: '11:15 AM', pad: 'Y', driver: 'Adam Cole', van: '#12 BISHOP' },
    ], STANDUP_DEFAULTS.DII5)
    expect(standupLines(s)).toEqual([{ driver: 'Adam Cole', standup: '10:50 AM', van: '#12 BISHOP' }, { driver: 'zoe Lane', standup: '11:40 AM', van: '#4 KING' }])
  })
})
