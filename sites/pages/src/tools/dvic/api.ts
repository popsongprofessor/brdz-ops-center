import { FORMS, SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { dvicConfirm, FETCH_TIMEOUT_MS } from '../../config/timing'
import { newRequestId, submitGoogleForm } from '../../lib/forms'
import { fetchSheetCsv, fetchSheetObjects } from '../../lib/gviz'
import { parseCsv, rowsToObjects } from '../../lib/csv'
import { delay } from '../../lib/time'
import { interpretDvic, type DvicRead } from './logic'

async function optionalObjects(sheetId: string, tab: string): Promise<Record<string, string>[] | null> {
  try {
    return await fetchSheetObjects(sheetId, tab, { timeoutMs: FETCH_TIMEOUT_MS.dvic })
  } catch {
    return null
  }
}

export async function readDvic(station: StationId, today: string): Promise<DvicRead> {
  const [statusRows, detailRows, requestStatus, requestCsv] = await Promise.all([
    fetchSheetObjects(SHEETS.dvic, 'Status', { timeoutMs: FETCH_TIMEOUT_MS.dvic }),
    fetchSheetObjects(SHEETS.dvic, `Rows_${station}`, { timeoutMs: FETCH_TIMEOUT_MS.dvic }),
    optionalObjects(SHEETS.dvic, 'RequestStatus'),
    fetchSheetCsv(SHEETS.dvicRequests, 'Requests', FETCH_TIMEOUT_MS.dvic).catch(() => null),
  ])
  let requestsOk = false
  let requestRows: Record<string, string>[] | null = null
  if (requestCsv) {
    const parsed = parseCsv(requestCsv)
    const head = (parsed[0] ?? []).map((h) => String(h).trim().toLowerCase())
    requestsOk = head.includes('request_id')
    requestRows = requestsOk ? rowsToObjects(parsed) : []
  }
  return interpretDvic(statusRows, detailRows, requestStatus, requestRows, requestsOk, station, today)
}

export async function readDvicSettled(station: StationId, today: string): Promise<DvicRead> {
  let result = await readDvic(station, today)
  if (result.incomplete) {
    await delay(3000)
    result = await readDvic(station, today)
  }
  return result
}

export async function confirmDvicRequest(id: string): Promise<void> {
  const end = Date.now() + dvicConfirm.maxMs
  await delay(dvicConfirm.initialMs)
  for (;;) {
    let seen = false
    try {
      const rows = await fetchSheetObjects(SHEETS.dvicRequests, 'Requests', { timeoutMs: FETCH_TIMEOUT_MS.dvic })
      seen = rows.some((row) => row.request_id === id)
    } catch { seen = false }
    if (seen) return
    if (Date.now() >= end) throw new Error('The request could not be confirmed in the queue')
    await delay(dvicConfirm.pollMs)
  }
}

export async function submitDvicRequest(fields: Record<string, string | number | undefined>): Promise<void> {
  const id = String(fields.request_id ?? '')
  await submitGoogleForm(FORMS.dvic.url, FORMS.dvic.entry, fields)
  await confirmDvicRequest(id)
}

export function dvicCheckId(): string {
  return newRequestId('C')
}

export function dvicTextId(): string {
  return newRequestId('T')
}
