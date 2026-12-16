import { describe, expect, it } from 'vitest'
import { latestFor, toRecords, updateLabel } from './logic'

const day = '2026-12-12'
const csv = `date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes
${day},8:30 AM,routes,25,20,1,2,3,0,,"first pass"
${day},8:40 AM,reductions,24,19,1,2,3,0,2,"cut two"
2026-01-01,9:00 AM,routes,1,1,0,0,0,0,0,other day
`

describe('morning count records', () => {
  it('keeps today, sorts by time, and reads the latest value of each count', () => {
    const recs = toRecords(csv, day)
    expect(recs.map((r) => r.time)).toEqual(['8:30 AM', '8:40 AM'])
    expect(latestFor(recs, 'routes')?.routes).toBe(24)
    expect(latestFor(recs, 'reductions')?.reductions).toBe(2)
    expect(updateLabel('reductions').text).toBe('Reductions')
    expect(updateLabel('routes').text).toBe('Routes + roster')
    expect(recs[0]?.notes).toBe('first pass')
  })
})
