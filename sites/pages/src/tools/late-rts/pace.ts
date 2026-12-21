// Pace Check inside the Late RTS map (Clifford, Dec 18 2026): a route whose driver is behind gets a Details button with the
// pace graph and a reviewed text. Data: "BRDZ Pace Check Data" tab PaceCheck (written by the collector right after each
// on-road update, from the same Cortex capture) and PaceTexts (the sender's log, for the 2-hour guard and send status).
// Send = a type=pctext row on the Late RTS Requests form; the Mac mini collector sends it from Quo Operations.
// Rules ported from sites/squarespace-blocks/ops-center-build/pace-check/src/pc-shared.js (keep the two in step).
import { FORMS, SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { newRequestId, submitGoogleForm } from '../../lib/forms'
import { fetchSheetObjects } from '../../lib/gviz'
import type { PaceRow } from '../pace/logic'

/** Clifford OK 2026-12-18 11:20 PM ET (personal phones). Set false to hide sending again. */
export const PACE_SEND_LIVE = true

export const PACE_CFG = { BEHIND_MIN: 60, COOLDOWN_MIN: 120, SLOW_RATIO: 0.95, GAP_REASON_MIN: 20, MSG_MAX: 600, MSG_MIN: 20 }
const SIGN = ' - BRDZ Robot'
const BARRIER_Q = 'Are you running into any barriers out there, or could you use any assistance? If so, let us know in your dispatch chat.'
const PENDING_KEY = 'pcPending'

export interface PaceGaps { count: number; lostMin: number; longestMin?: number; longestAt?: number | null; stalledMin?: number }
export type PaceRowX = PaceRow & {
  finished?: boolean
  gaps?: PaceGaps
  needSph?: number | null
  firstStopDone?: boolean
  firstStopAct?: number | null
  firstStopPlan?: number | null
  lastAe?: number
  primary?: string | null
}
export interface PaceSet { date: string; pulledAt?: string; asOfTxt?: string; rows: PaceRowX[] }
export interface PaceText { request_id: string; station: string; date: string; route: string; driver_key: string; status: string; at: number; why: string }
export interface PaceLoad { data: PaceSet | null; texts: PaceText[]; textsOk: boolean; error?: string }

export async function loadPace(station: StationId, today: string): Promise<PaceLoad> {
  const [rows, texts] = await Promise.all([
    fetchSheetObjects(SHEETS.paceCheck, 'PaceCheck', { timeoutMs: 25000, mustHave: 'station' }),
    fetchSheetObjects(SHEETS.paceCheck, 'PaceTexts', { timeoutMs: 25000, mustHave: 'request_id' }).then((r) => ({ ok: true, r }), () => ({ ok: false, r: [] as Record<string, string>[] })),
  ])
  const log = texts.r.filter((t) => String(t.station).toUpperCase() === station && t.date === today).map((t) => {
    let why = ''
    try { why = (JSON.parse(t.json || t.detail || '{}') as { why?: string }).why || '' } catch { why = '' }
    return { request_id: t.request_id, station: t.station, date: t.date, route: t.route || t.route_code || '', driver_key: t.driver_key, status: String(t.status || '').toLowerCase(), at: Date.parse(t.status_at_iso || t.at || '') || 0, why }
  })
  const row = rows.find((r) => String(r.station).toUpperCase() === station)
  if (!row) return { data: null, texts: log, textsOk: texts.ok }
  if (String(row.status).toLowerCase() !== 'ok') return { data: null, texts: log, textsOk: texts.ok, error: `pace row marked ${row.status || 'empty'}` }
  const parts = Number(row.parts) || 1
  try {
    const data = JSON.parse(Array.from({ length: parts }, (_, i) => row[`json${i + 1}`] || '').join('')) as PaceSet
    if (!data?.rows) return { data: null, texts: log, textsOk: texts.ok, error: 'pace data unreadable' }
    if (data.date !== today) return { data: null, texts: log, textsOk: texts.ok }
    return { data, texts: log, textsOk: texts.ok }
  } catch {
    return { data: null, texts: log, textsOk: texts.ok, error: 'pace data unreadable' }
  }
}

export function isBehind(r: PaceRowX | undefined): r is PaceRowX {
  return !!r && !r.finished && (r.status === 'flag' || r.status === 'watch' || r.status === 'ok') && Number.isFinite(r.over) && Number.isFinite(r.projOut) && r.over > PACE_CFG.BEHIND_MIN
}

export function primaryTid(r: PaceRowX): string {
  const ds = r.drivers || []
  const p = ds.find((d) => d.role === 'Primary')
  if (p?.tid) return p.tid
  return ds.length === 1 && ds[0]?.tid ? ds[0].tid : ''
}
export function driverKey(station: StationId, r: PaceRowX): string {
  const t = primaryTid(r)
  return `${station}|${t ? `T:${t}` : `R:${r.code}`}`
}

export function fmtMin(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return ''
  const t = Math.round(m)
  const h = Math.floor(t / 60) % 24
  const mm = ((t % 60) + 60) % 60
  return `${(h + 11) % 12 + 1}:${mm < 10 ? '0' : ''}${mm} ${h < 12 ? 'AM' : 'PM'}`
}
function fmtDur(min: number): string {
  const v = Math.round(Math.abs(min))
  const h = Math.floor(v / 60)
  const m = v % 60
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
}
function joinAnd(a: string[]): string { return a.length <= 1 ? (a[0] || '') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` }

export function displayName(r: PaceRowX): string {
  const p = (r.drivers || []).find((d) => d.role === 'Primary')
  return p ? p.name : r.primary || r.name || ''
}

export interface PaceReason { key: 'pace' | 'gaps' | 'late' | 'earlier'; label: string; detail: string }
export function reasonsFor(r: PaceRowX): PaceReason[] {
  const out: PaceReason[] = []
  if (Number.isFinite(r.pace) && r.pace < PACE_CFG.SLOW_RATIO * 100) out.push({ key: 'pace', label: 'Pace too slow', detail: `Averaging ${r.sph != null ? `${r.sph} stops/hr` : `${r.pace}% of plan`}${r.planSph != null ? ` vs Amazon's plan of ${r.planSph}/hr` : ''}${r.needSph ? `; needs about ${r.needSph}/hr from here to make 10 hours` : ''} (${r.paceBasis || 'recent stops'})` })
  const g = r.gaps
  if (g && g.lostMin >= PACE_CFG.GAP_REASON_MIN) out.push({ key: 'gaps', label: 'Long gaps between stops', detail: `${g.count} long gap${g.count === 1 ? '' : 's'} (${g.lostMin} min more than planned${g.longestMin ? `; longest ${g.longestMin} min after ${fmtMin(g.longestAt)}` : ''})${g.stalledMin ? `; no stop for the last ${g.stalledMin} min` : ''}` })
  if (r.lateStart) out.push({ key: 'late', label: 'Late start', detail: r.firstStopPlan != null
    ? (r.firstStopDone === false ? `No stop reached yet, ${r.lateMin} min after Amazon's planned first-stop time (${fmtMin(r.firstStopPlan)})` : `First stop reached ${fmtMin(r.firstStopAct)}, ${r.lateMin} min after Amazon's planned first-stop time (${fmtMin(r.firstStopPlan)})`)
    : `First stop reached more than 15 min after Amazon's planned first-stop time (${r.lateMin} min)` })
  if (!out.length) out.push({ key: 'earlier', label: 'Lost time earlier', detail: `Moving at about plan pace now but still ${r.behind > 0 ? `${r.behind} min behind plan` : 'behind'} from earlier in the route` })
  return out
}

/** The driver text, same words as the old Pace Check page (pc-shared driverText). */
export function driverText(r: PaceRowX, zone: string, asOfTxt?: string): string {
  const first = displayName(r).trim().split(/\s+/)[0] || 'there'
  const hi = `Hi ${first}, BRDZ Dispatch pace check on ${r.code}${asOfTxt ? ` (${asOfTxt} ${zone})` : ''}: ${r.done} of ${r.total} stops done. `
  const where = `At your current pace you'd finish around ${fmtMin(r.projOut)} ${zone}, ${fmtDur(r.over)} past your 10-hour mark (${fmtMin(r.limit)}). `
  const why: string[] = []
  for (const x of reasonsFor(r)) {
    if (x.key === 'pace') why.push(`your pace is ${r.sph != null ? `${r.sph} stops/hr` : `${r.pace}% of plan`}${r.planSph != null ? ` vs Amazon's plan of ${r.planSph}/hr` : ''}`)
    if (x.key === 'gaps' && r.gaps) {
      const older = r.gaps.count - (r.gaps.stalledMin ? 1 : 0)
      if (older > 0) why.push(`${older === 1 ? 'a long gap' : `${older} long gaps`} between stops`)
      if (r.gaps.stalledMin) why.push(`no stop has been completed since ${fmtMin(r.lastAe)} (${fmtDur(r.gaps.stalledMin)})`)
      if (older <= 0 && !r.gaps.stalledMin) why.push('long gaps between stops')
    }
    if (x.key === 'late') why.push(r.firstStopDone === false ? `you have not reached a stop yet, about ${r.lateMin} min after Amazon's planned first-stop time` : `you reached your first stop about ${r.lateMin} min after Amazon's planned first-stop time`)
    if (x.key === 'earlier') why.push('time was lost earlier in the route and has not been made back')
  }
  const whyTxt = why.length ? `Why: ${joinAnd(why)}. ` : ''
  const ask = `We need you to speed up${r.needSph ? ` to about ${r.needSph} stops/hr` : ''} to finish within 10 hours. ${BARRIER_Q}`
  return hi + where + whyTxt + ask + SIGN
}

/* ---------- 2-hour guard: PaceTexts (sender log) + this browser's own pending presses ---------- */
interface Pending { key: string; route: string; station: string; at: number; request_id: string }
function readPending(): Pending[] {
  try {
    const now = Date.now()
    const list = (JSON.parse(localStorage.getItem(PENDING_KEY) || '[]') as Pending[]).filter((x) => now - x.at < 3 * 3600000)
    localStorage.setItem(PENDING_KEY, JSON.stringify(list))
    return list
  } catch { return [] }
}
function addPending(p: Pending) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(readPending().concat(p))) } catch { /* ignore */ }
}

export interface Guard { blocked: boolean; status?: string; at?: number; untilMs?: number; why?: string }
/** Latest Pace Check text for this driver today. Blocked for 2 hours after a sent/sending/requested text. */
export function guardFor(texts: PaceText[], key: string, now = Date.now()): Guard {
  const seen = new Set(texts.map((t) => t.request_id))
  const log = texts.filter((t) => t.driver_key === key).map((t) => ({ status: t.status, at: t.at, why: t.why }))
    .concat(readPending().filter((p) => p.key === key && !seen.has(p.request_id)).map((p) => ({ status: 'requested', at: p.at, why: '' })))
  const last = log.sort((a, b) => b.at - a.at)[0]
  if (!last) return { blocked: false }
  const counts = ['sent', 'sending', 'requested'].includes(last.status)
  const recent = log.find((x) => ['sent', 'sending', 'requested'].includes(x.status))
  const untilMs = recent ? recent.at + PACE_CFG.COOLDOWN_MIN * 60000 : undefined
  return { blocked: !!recent && now < (untilMs || 0), status: last.status, at: last.at, untilMs, why: counts ? '' : last.why }
}

export async function sendPaceText(station: StationId, row: PaceRowX, message: string, by: string): Promise<string> {
  const id = newRequestId('P')
  const at = Date.now()
  const key = driverKey(station, row)
  await submitGoogleForm(FORMS.lateRts.url, FORMS.lateRts.entry, {
    request_id: id,
    type: 'pctext',
    station,
    route_code: row.code,
    status: message.trim(),
    rescuer: key,
    mode: 'personal',
    requested_by: by,
    client_epoch: at,
  })
  addPending({ key, route: row.code, station, at, request_id: id })
  return id
}
