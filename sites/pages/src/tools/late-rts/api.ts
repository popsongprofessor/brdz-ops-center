import { FORMS, SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { FETCH_TIMEOUT_MS, lateRtsConfirm } from '../../config/timing'
import { parseCsv, rowsToObjects } from '../../lib/csv'
import { newRequestId, submitGoogleForm } from '../../lib/forms'
import { fetchSheetCsv, fetchSheetObjects } from '../../lib/gviz'
import { delay } from '../../lib/time'
import { latestFromTabs, type LateLoad } from './logic'

export async function loadLateRts(station: StationId, now = Date.now()): Promise<LateLoad> {
  const [snapText, reqText, statRows] = await Promise.all([
    fetchSheetCsv(SHEETS.lateRts, 'Snapshots', FETCH_TIMEOUT_MS.lateRts),
    fetchSheetCsv(SHEETS.lateRtsRequests, 'Requests', FETCH_TIMEOUT_MS.lateRts).catch(() => ''),
    fetchSheetObjects(SHEETS.lateRts, 'RequestStatus', { timeoutMs: FETCH_TIMEOUT_MS.lateRts }).catch(() => [] as Record<string, string>[]),
  ])
  const snaps = rowsToObjects(parseCsv(snapText))
  const parsed = reqText ? parseCsv(reqText) : []
  const head = (parsed[0] ?? []).map((h) => String(h).trim().toLowerCase())
  const requestsOk = head.includes('request_id')
  const reqRows = requestsOk ? rowsToObjects(parsed) : []
  return latestFromTabs(snaps, reqRows, statRows, station, requestsOk, now)
}

async function confirmLateRequest(id: string): Promise<void> {
  const end = Date.now() + lateRtsConfirm.maxMs
  await delay(lateRtsConfirm.initialMs)
  for (;;) {
    let seen = false
    try {
      const rows = await fetchSheetObjects(SHEETS.lateRtsRequests, 'Requests', { timeoutMs: FETCH_TIMEOUT_MS.lateRts })
      seen = rows.some((row) => row.request_id === id)
    } catch { seen = false }
    if (seen) return
    if (Date.now() >= end) throw new Error('The request could not be confirmed in the queue')
    await delay(lateRtsConfirm.pollMs)
  }
}

export async function submitLateRefresh(station: StationId, by: string, at = Date.now()): Promise<string> {
  const id = newRequestId('R')
  await submitGoogleForm(FORMS.lateRts.url, FORMS.lateRts.entry, {
    request_id: id,
    type: 'refresh',
    station,
    route_code: '',
    status: '',
    rescuer: '',
    mode: 'live',
    requested_by: by,
    client_epoch: at,
  })
  await confirmLateRequest(id)
  return id
}
