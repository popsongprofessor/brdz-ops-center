import { SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { FETCH_TIMEOUT_MS } from '../../config/timing'
import { fetchSheetCsv } from '../../lib/gviz'
import { toRecords, type MorningRecord } from './logic'

export async function loadMorningCount(station: StationId, day: string): Promise<MorningRecord[]> {
  const text = await fetchSheetCsv(SHEETS.morningCount, station, FETCH_TIMEOUT_MS.morningCount)
  return toRecords(text, day)
}
