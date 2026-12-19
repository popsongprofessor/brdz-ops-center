import { SHEETS } from '../../config/endpoints'
import { fetchSheetObjects } from '../../lib/gviz'
import { timeLabel } from './standup'

/* Slack day-of-ops sheets (Clifford Dec 19 2026: always accurate for waves and pads). The Mac mini collector reads
   "BRDZ_Sendout_DATE.xlsx" / "BRDZ_C0-Info_DATE.xlsx" (DII5) and "BRDZ Wave Sheets MM-DD-YY.xlsx" (DII4) from Slack
   and writes one row per route to Late RTS Data > DayOfOps:
   station, date, cycle, route, wave (HH:MM 24h), dispatch, pad (GREEN/ORANGE/BLUE or X/Y/Z), staging, lane, file, postedAt, pulledAt. */

export interface DayOps { waveOf: Record<string, string>; pads: Record<string, string>; routes: number; file: string; postedAt: string }

function label(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || '').trim())
  return m ? timeLabel(Number(m[1]) * 60 + Number(m[2])) : ''
}

export function dayOpsFrom(rows: Record<string, string>[], station: string, day: string): DayOps | null {
  const mine = rows.filter((r) => String(r.station).toUpperCase() === station && r.date === day && r.route)
  if (!mine.length) return null
  const waveOf: Record<string, string> = {}
  const votes: Record<string, Record<string, number>> = {}
  let file = '', postedAt = ''
  for (const r of mine) {
    const code = String(r.route).toUpperCase().trim()
    const w = label(r.wave)
    if (w) waveOf[code] = w
    const pad = String(r.pad || '').toUpperCase().trim()
    if (w && pad) { const v = votes[w] || (votes[w] = {}); v[pad] = (v[pad] || 0) + 1 }
    if (String(r.postedat || '') > postedAt) { postedAt = String(r.postedat); file = String(r.file || '') }
  }
  const pads: Record<string, string> = {}
  for (const [w, v] of Object.entries(votes)) pads[w] = Object.entries(v).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  return { waveOf, pads, routes: mine.length, file, postedAt }
}

export async function loadDayOps(station: string, day: string): Promise<DayOps | null> {
  try {
    const rows = await fetchSheetObjects(SHEETS.lateRts, 'DayOfOps', { timeoutMs: 20_000, mustHave: 'route' })
    return dayOpsFrom(rows, station, day)
  } catch { return null }   // tab not there yet, or not shared: the board falls back to the route sheet PDF
}
