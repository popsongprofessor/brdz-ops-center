export const PACE_STALE_MIN = 50
export const PACE_REASONS: Record<string, [string, string]> = {
  slow: ['Moving too slowly', 'slow'],
  slowLate: ['Slow + late start', 'slow'],
  late: ['Started late', 'late'],
  earlier: ['Behind from earlier', 'earlier'],
}

export interface PaceDriver { name: string; role?: string; routes?: number; tid?: string }
export interface PaceRow {
  code: string
  name?: string
  status: string
  reason?: string
  drivers?: PaceDriver[]
  primaryBasis?: string
  done: number
  total: number
  pace: number
  behind: number
  lateStart?: boolean
  lateMin: number
  projOut: number
  over: number
  msg?: string
  plan?: number[][]
  act?: number[][]
  limit?: number
  driveBack?: number
  brkAdd?: number
  projLast?: number
  shiftStart?: number
  sph?: number
  planSph?: number
  paceBasis?: string
  standup?: { txt: string } | null
  standupWhy?: string
  expBasis?: string
  expDep?: number
  depAct?: number | null
  overPlan?: number
}

export function lateText(row: PaceRow): string {
  if (row.lateStart) return `+${row.lateMin} min late`
  if (row.lateMin > 0) return `${row.lateMin} min (ok)`
  return 'on time'
}

export function clockMinutesLabel(minutes: number): string {
  if (!Number.isFinite(minutes)) return ''
  const rounded = Math.round(minutes)
  const hour = Math.floor(rounded / 60) % 24
  const minute = ((rounded % 60) + 60) % 60
  return `${(hour + 11) % 12 + 1}:${minute < 10 ? '0' : ''}${minute} ${hour < 12 ? 'AM' : 'PM'}`
}

export function paceCounts(rows: PaceRow[]) {
  const flagged = rows.filter((row) => row.status === 'flag')
  const watch = rows.filter((row) => row.status === 'watch')
  const counts = { slow: 0, slowLate: 0, late: 0, earlier: 0 }
  for (const row of flagged) {
    const key = row.reason as keyof typeof counts
    if (key in counts) counts[key] += 1
  }
  return { flagged, watch, counts }
}

export function filterPace(flagged: PaceRow[], watch: PaceRow[], filter: string): PaceRow[] {
  if (filter === 'watch') return watch
  if (filter === 'all') return flagged
  return flagged.filter((row) => row.reason === filter)
}

export function primaryDriver(row: PaceRow): { label: string; helpers: string[]; note: string } {
  const drivers = row.drivers || []
  if (drivers.length < 2) return { label: row.name || '', helpers: [], note: '' }
  const primary = drivers.find((driver) => driver.role === 'Primary')
  if (!primary) return { label: drivers.map((driver) => driver.name).join(' / '), helpers: [], note: 'Primary unconfirmed' }
  return {
    label: primary.name,
    helpers: drivers.filter((driver) => driver !== primary).map((driver) => `Helper: ${driver.name}${driver.routes && driver.routes > 1 ? ` (on ${driver.routes} routes)` : ''}`),
    note: row.primaryBasis === 'inferred' ? 'Primary (inferred)' : 'Primary',
  }
}
