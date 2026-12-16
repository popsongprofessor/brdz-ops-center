import { SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { FETCH_TIMEOUT_MS } from '../../config/timing'
import { fetchSheetCsv } from '../../lib/gviz'
import { edvConfigured, latestFromCsv, type EdvSnapshot } from './logic'

export async function loadEdvSnapshot(station: StationId, day: string): Promise<EdvSnapshot | null> {
  if (!edvConfigured(SHEETS.edv)) throw new Error('not connected')
  const text = await fetchSheetCsv(SHEETS.edv, station, FETCH_TIMEOUT_MS.edv)
  return latestFromCsv(text, day)
}
