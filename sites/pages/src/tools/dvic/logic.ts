import { num, isTrue, normDate } from '../../lib/csv'
import { dayIn } from '../../lib/time'
import type { StationId } from '../../config/stations'

export const DVIC_STATIONS: Record<StationId, { auto: string; first: string }> = {
  DII5: { auto: '10:30, 11:00, 11:30, 12:00 and 12:30 ET', first: '10:30 AM ET' },
  DII4: { auto: '11:30, 12:00, 12:30, 1:00 and 1:30 CT', first: '11:30 AM CT' },
}

export const DVIC_EXPIRE_MIN = 20
export const DVIC_SENDING_STUCK_MIN = 10
export const DVIC_GAP_MIN = 30
export const DVIC_MAX_PER_DAY = 2
export const DVIC_SIG = 'BRDZ Robot'

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v'])

export function nameKey(name: unknown): string {
  const parts = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z ]/g, ' ')
    .split(/\s+/)
    .filter((part) => part && !SUFFIXES.has(part))
  return parts.length ? `${parts[0]}|${parts[parts.length - 1]}` : ''
}

export function firstName(name: unknown): string {
  const parts = String(name || '').trim().split(/\s+/)
  const first = parts[0] ?? ''
  if (first.replace(/[^A-Za-z]/g, '').length <= 2 && parts.length > 2) return `${first} ${parts[1]}`
  return first
}

export interface DvicPerson {
  name: string
  vin4: string
  seconds: number | null
  routeCode: string
  routeId: string
  sweeper: boolean
  startedLocal: string
}

export interface DvicCounts {
  preTrips: number
  over90: number
  under90: number
  unavailable: number
  routes: number
  routeDriversInspected: number
  sweepers: number
  notInspected: number
}

export interface DvicSnap {
  station: string
  date: string
  status: string
  trigger: string
  checkedLocal: string
  reason: string
  notes: string
  counts: DvicCounts
  under90: DvicPerson[]
  unavailable: DvicPerson[]
  notInspected: DvicPerson[]
  passed: DvicPerson[]
  rowCount: number | null
  rowsFound: number
}

export interface DvicRequest {
  id: string
  type: string
  key: string
  routeCode: string
  ms: number
  state: string
  at: number
  detail: string
}

function byName(a: DvicPerson, b: DvicPerson): number {
  return a.name.localeCompare(b.name) || String(a.routeCode).localeCompare(String(b.routeCode))
}

export function buildSnap(status: Record<string, string>, rowObjs: Record<string, string>[]): DvicSnap {
  const rows = rowObjs.filter((r) => r.check_id === status.check_id)
  function pick(list: string): DvicPerson[] {
    return rows
      .filter((r) => r.list === list)
      .map((r) => {
        let vin = String(r.vin4 || '').trim()
        if (/^\d{1,3}$/.test(vin)) vin = (`000${vin}`).slice(-4)
        return {
          name: r.name ?? '',
          vin4: vin,
          seconds: num(r.seconds),
          routeCode: r.route_code ?? '',
          routeId: r.route_id ?? '',
          sweeper: isTrue(r.sweeper),
          startedLocal: r.started_local ?? '',
        }
      })
      .sort(byName)
  }
  return {
    station: status.station ?? '',
    date: normDate(status.date),
    status: status.status ?? '',
    trigger: status.trigger ?? '',
    checkedLocal: status.checked_local ?? '',
    reason: status.reason ?? '',
    notes: status.notes ?? '',
    counts: {
      preTrips: num(status.pre_trips) || 0,
      over90: num(status.over90) || 0,
      under90: num(status.under90) || 0,
      unavailable: num(status.unavailable) || 0,
      routes: num(status.routes) || 0,
      routeDriversInspected: num(status.route_drivers_inspected) || 0,
      sweepers: num(status.sweepers) || 0,
      notInspected: num(status.not_inspected) || 0,
    },
    under90: pick('under90'),
    unavailable: pick('unavailable'),
    notInspected: pick('notInspected'),
    passed: pick('passed'),
    rowCount: num(status.row_count),
    rowsFound: rows.length,
  }
}

export function reqMs(row: Record<string, string>): number {
  const client = Number(row.client_epoch)
  return Number.isFinite(client) && client > 0 ? client : Number.NaN
}

export function buildRequests(
  reqRows: Record<string, string>[],
  statRows: Record<string, string>[] | null,
  station: StationId,
  tz: string,
  now = Date.now(),
): DvicRequest[] {
  const today = dayIn(now, tz)
  const byId: Record<string, Record<string, string>> = {}
  for (const row of statRows ?? []) if (row.request_id) byId[row.request_id] = row
  const out: DvicRequest[] = []
  const seen: Record<string, 1> = {}
  for (const row of reqRows) {
    if (!row.request_id || seen[row.request_id]) continue
    seen[row.request_id] = 1
    if (String(row.station).toUpperCase() !== station) continue
    const ms = reqMs(row)
    if (!Number.isFinite(ms) || dayIn(ms, tz) !== today) continue
    const statusRow = byId[row.request_id]
    const status = statusRow ? statusRow.status ?? '' : ''
    const at = statusRow ? Date.parse(statusRow.status_at_iso ?? '') : Number.NaN
    let state = status
    if (!status) state = (now - ms) / 60000 > DVIC_EXPIRE_MIN ? 'expired' : 'queued'
    else if (status === 'sending' && (now - at) / 60000 > DVIC_SENDING_STUCK_MIN) state = 'failed'
    else if (status === 'received') state = (now - ms) / 60000 > DVIC_EXPIRE_MIN ? 'expired' : 'queued'
    out.push({
      id: row.request_id,
      type: row.type ?? '',
      key: nameKey(row.driver_name),
      routeCode: row.route_code ?? '',
      ms,
      state,
      at: Number.isFinite(at) ? at : ms,
      detail: statusRow ? statusRow.detail ?? '' : '',
    })
  }
  return out
}

export interface TextInfo {
  last: DvicRequest | null
  block: string
}

export function textInfo(reqs: DvicRequest[], name: string, routeCode: string, canWrite: boolean, now = Date.now()): TextInfo {
  const key = nameKey(name)
  const mine = reqs.filter((t) => t.type === 'text' && t.key === key)
  const gate = mine.filter((t) => t.state === 'sending' || t.state === 'sent')
  let lastAt = 0
  for (const item of gate) lastAt = Math.max(lastAt, item.at)
  const last = mine.slice().sort((a, b) => b.at - a.at)[0] ?? null
  let block = ''
  if (!canWrite) block = 'Text sending is not connected yet'
  else if (!routeCode) block = 'Sweeper: no route, so no work phone on record'
  else if (mine.some((t) => t.state === 'queued' || t.state === 'sending')) block = 'A text is on its way'
  else if (gate.length >= DVIC_MAX_PER_DAY) block = `Already texted ${DVIC_MAX_PER_DAY} times today`
  else if (lastAt && now - lastAt < DVIC_GAP_MIN * 60000) block = `Texted less than ${DVIC_GAP_MIN} minutes ago`
  return { last, block }
}

export function textStatusLabel(state: string, at: number, tz: string): { label: string; cls: 'sent' | 'wait' | 'fail' } {
  if (state === 'sent') return { label: `Sent ${new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(at))}`, cls: 'sent' }
  if (state === 'queued') return { label: 'Queued', cls: 'wait' }
  if (state === 'sending') return { label: 'Sending…', cls: 'wait' }
  if (state === 'expired') return { label: 'Not sent (not picked up in time)', cls: 'fail' }
  if (state === 'rejected') return { label: 'Not sent', cls: 'fail' }
  return { label: 'Failed', cls: 'fail' }
}

export const DVIC_TEMPLATES: Record<string, string> = {
  under90: `Hi {first}, your pre-trip inspection (DVIC) on the van ending {vin4} took {secs} seconds today. Pre-trips need at least 90 seconds. Please take your time and do the full inspection. - ${DVIC_SIG}`,
  unavailable: `Hi {first}, we could not read the time on your pre-trip inspection (DVIC) for the van ending {vin4} today. Please make sure your pre-trip is complete and takes at least 90 seconds. - ${DVIC_SIG}`,
  notInspected: `Hi {first}, we don't see a pre-trip inspection (DVIC) for you yet today. Please complete it (at least 90 seconds) before you leave the station. - ${DVIC_SIG}`,
}

export function fillTemplate(reason: string, row: DvicPerson): string {
  return (DVIC_TEMPLATES[reason] ?? '')
    .replace('{first}', firstName(row.name))
    .replace('{vin4}', row.vin4 || '')
    .replace('{secs}', String(row.seconds ?? ''))
}

export function ensureSignature(message: string): string {
  return /BRDZ Robot\s*$/.test(message) ? message : `${message} - ${DVIC_SIG}`
}

export function routeLabel(row: DvicPerson): string {
  return row.sweeper ? 'Sweeper' : (row.routeCode || '—')
}

export interface DvicRead {
  snap: DvicSnap | null
  incomplete: boolean
  requestsOk: boolean
  reqRows: Record<string, string>[]
  statRows: Record<string, string>[]
}

export function interpretDvic(
  statusRows: Record<string, string>[],
  detailRows: Record<string, string>[],
  requestStatus: Record<string, string>[] | null,
  requestRows: Record<string, string>[] | null,
  requestsOk: boolean,
  station: StationId,
  today: string,
): DvicRead {
  const mine = statusRows.filter((r) => String(r.station).toUpperCase() === station)
  const latest = mine[mine.length - 1] ?? null
  let snap: DvicSnap | null = null
  let incomplete = false
  if (latest && normDate(latest.date) === today) {
    if (latest.status === 'ok') {
      snap = buildSnap(latest, detailRows)
      if (snap.rowsFound !== snap.rowCount) {
        incomplete = true
        snap = null
      }
    } else snap = buildSnap(latest, [])
  }
  return {
    snap,
    incomplete,
    requestsOk,
    reqRows: requestsOk && requestRows ? requestRows : [],
    statRows: requestStatus ?? [],
  }
}
