import type { StationId } from '../../config/stations'
import { STATIONS } from '../../config/stations'
import { num, normDate, parseCsv } from '../../lib/csv'
import { fmtTime, longDate, parseTime } from '../../lib/time'

export const MORNING_STATIONS: Record<StationId, { reductions: string }> = {
  DII5: { reductions: '8:40, 8:50 and 9:00 ET' },
  DII4: { reductions: '8:40, 8:50 and 9:05 CT' },
}

export const MORNING_FIELDS = [
  { k: 'routes', label: 'Routes', hot: true },
  { k: 'drivers', label: 'Drivers', hot: false },
  { k: 'bud', label: 'BUD', hot: false },
  { k: 'lead_da', label: 'Lead DA', hot: false },
  { k: 'training', label: 'Training', hot: false },
  { k: 'van_maintenance', label: 'Van Maintenance', hot: false },
  { k: 'reductions', label: 'Reductions', hot: false },
] as const

export type MorningField = (typeof MORNING_FIELDS)[number]['k']

export interface MorningRecord {
  mins: number | null
  time: string
  type: string
  notes: string
  order: number
  routes: number | null
  drivers: number | null
  bud: number | null
  lead_da: number | null
  training: number | null
  van_maintenance: number | null
  reductions: number | null
}

const COUNT_KEYS: MorningField[] = ['routes', 'drivers', 'bud', 'lead_da', 'training', 'van_maintenance', 'reductions']

export function toRecords(text: string, wantDate: string): MorningRecord[] {
  const rows = parseCsv(text)
  if (!rows.length) return []
  const head = (rows[0] ?? []).map((h) => String(h).trim().toLowerCase())
  const col = (name: string) => head.indexOf(name)
  const ix = {
    date: col('date'),
    time: col('update_time_local'),
    type: col('update_type'),
    routes: col('routes'),
    drivers: col('drivers'),
    bud: col('bud'),
    lead_da: col('lead_da'),
    training: col('training'),
    van_maintenance: col('van_maintenance'),
    reductions: col('reductions'),
    notes: col('notes'),
  }
  if (ix.date < 0) return []
  const out: MorningRecord[] = []
  for (let r = 1; r < rows.length; r++) {
    const x = rows[r] ?? []
    if (normDate(x[ix.date]) !== wantDate) continue
    const tm = ix.time >= 0 ? parseTime(x[ix.time]) : null
    const rec: MorningRecord = {
      mins: tm,
      time: fmtTime(tm, ix.time >= 0 ? x[ix.time] : ''),
      type: ix.type >= 0 ? String(x[ix.type] ?? '').trim().toLowerCase() : '',
      notes: ix.notes >= 0 ? String(x[ix.notes] ?? '').trim() : '',
      order: r,
      routes: null,
      drivers: null,
      bud: null,
      lead_da: null,
      training: null,
      van_maintenance: null,
      reductions: null,
    }
    for (const key of COUNT_KEYS) {
      const i = ix[key]
      rec[key] = i >= 0 ? num(x[i]) : null
    }
    out.push(rec)
  }
  out.sort((a, b) => ((a.mins === null ? -1 : a.mins) - (b.mins === null ? -1 : b.mins)) || (a.order - b.order))
  return out
}

export function latestFor(recs: MorningRecord[], key: MorningField): MorningRecord | null {
  for (let i = recs.length - 1; i >= 0; i--) {
    const rec = recs[i]
    if (rec && rec[key] !== null) return rec
  }
  return null
}

export function morningFoot(day: string, station: StationId): string {
  const cfg = STATIONS[station]
  const extra = MORNING_STATIONS[station]
  return `${longDate(day)} · ${station} · routes and roster are re-read every 5 minutes from 8:30 to 8:45 ${cfg.zone}; reductions at ${extra.reductions}.`
}

export function updateLabel(type: string): { text: string; kind: 'r' | 'x' } {
  return type === 'reductions' ? { text: 'Reductions', kind: 'x' } : { text: 'Routes + roster', kind: 'r' }
}
