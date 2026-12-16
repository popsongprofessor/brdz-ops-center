export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const src = String(text || '').replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i] ?? ''
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (c !== '\r') field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

export function rowsToObjects(rows: string[][]): Record<string, string>[] {
  if (!rows.length) return []
  const head = (rows[0] ?? []).map((h) => String(h).trim().toLowerCase())
  const out: Record<string, string>[] = []
  for (let r = 1; r < rows.length; r++) {
    const source = rows[r] ?? []
    const obj: Record<string, string> = {}
    for (let c = 0; c < head.length; c++) obj[head[c] ?? ''] = source[c] === undefined ? '' : source[c]
    out.push(obj)
  }
  return out
}

export function num(value: unknown): number | null {
  const text = String(value == null ? '' : value).replace(/,/g, '').trim()
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null
}

export function normDate(value: unknown): string {
  const text = String(value || '').trim()
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (match) return `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`
  return ''
}

export function isTrue(value: unknown): boolean {
  return /^(true|1|yes)$/i.test(String(value || ''))
}
