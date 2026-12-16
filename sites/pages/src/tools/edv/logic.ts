import { normDate, parseCsv } from '../../lib/csv'

export interface EdvRoute { code: string; miles: number; lat: number; lng: number }
export interface EdvVan {
  name: string
  last4: string
  inMaintenance?: boolean
  flag: string
  dte?: number
  soc?: number | null
  chargingLabel?: string
  safe?: number
  lastContact?: string
  matchedBy?: string
}
export interface EdvSnapshot {
  status: string
  date: string
  station: string
  example?: boolean
  revision?: number
  builtAt?: string
  stats: { n: number; lo: number; hi: number; avg: number }
  routes: EdvRoute[]
  longRoutes?: { code: string; miles: number }[]
  mismatches?: { fileOnly?: string[]; cortexOnly?: string[] }
  miles?: { file: string; postedAt?: string }
  cortexReadAt?: string
  charge?: {
    status: string
    reason?: string
    readAt?: string
    charged?: number
    uncharged?: number
    partly?: number
    counts?: { ok: number; red: number; noreading: number }
    maintenance?: boolean
    vans?: EdvVan[]
    ambiguous?: number
  }
  recommend?: {
    status: string
    picks?: { code: string; miles: number; van?: { name: string; last4: string; safe: number } | null; margin?: number; note?: string }[]
    uncovered?: number
    long?: number
  }
}

export function milesColor(mi: number, lo: number, hi: number): string {
  const t = hi > lo ? Math.max(0, Math.min(1, (mi - lo) / (hi - lo))) : 0.5
  return `rgb(${Math.round(0 + 224 * t)},${Math.round(96 - 96 * t)},${Math.round(255 - 255 * t)})`
}

export function latestFromCsv(text: string, wantDate: string): EdvSnapshot | null {
  const rows = parseCsv(text)
  if (!rows.length) return null
  const head = (rows[0] ?? []).map((h) => String(h).trim().toLowerCase())
  const iDate = head.indexOf('date')
  const iJson = head.indexOf('json')
  const iRev = head.indexOf('revision')
  const iBuilt = head.indexOf('builtat')
  if (iDate < 0 || iJson < 0) return null
  let best: EdvSnapshot | null = null
  let bestRev = -1
  let bestBuilt = ''
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? []
    if (normDate(row[iDate]) !== wantDate) continue
    const rev = iRev >= 0 ? Number(row[iRev]) || 0 : 0
    const built = iBuilt >= 0 ? String(row[iBuilt] || '') : ''
    if (!best || rev > bestRev || (rev === bestRev && built > bestBuilt)) {
      try {
        best = JSON.parse(row[iJson] ?? '') as EdvSnapshot
        bestRev = rev
        bestBuilt = built
      } catch { /* skip bad json */ }
    }
  }
  return best
}

export function edvConfigured(sheetId: string): boolean {
  return /^[a-zA-Z0-9_-]{20,}$/.test(sheetId) && !sheetId.startsWith('PASTE_')
}
