import { gvizCsvUrl } from '../config/endpoints'
import { parseCsv, rowsToObjects } from './csv'

export class SheetError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SheetError'
  }
}

export async function fetchSheetCsv(sheetId: string, tab: string, timeoutMs = 20_000): Promise<string> {
  if (!sheetId) throw new SheetError('no sheet')
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(gvizCsvUrl(sheetId, tab), { cache: 'no-store', signal: ctl.signal })
    if (!res.ok) throw new SheetError(`HTTP ${res.status}`)
    const text = await res.text()
    if (/^\s*<(!doctype|html)/i.test(text)) throw new SheetError('not csv')
    return text
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchSheetObjects(
  sheetId: string,
  tab: string,
  opts?: { timeoutMs?: number; mustHave?: string },
): Promise<Record<string, string>[]> {
  const text = await fetchSheetCsv(sheetId, tab, opts?.timeoutMs)
  const objects = rowsToObjects(parseCsv(text))
  const must = opts?.mustHave
  if (must && objects.length && !(must in objects[0])) throw new SheetError(`tab ${tab} missing`)
  if (must && !objects.length && !text.toLowerCase().includes(must)) throw new SheetError(`tab ${tab} missing`)
  return objects
}
