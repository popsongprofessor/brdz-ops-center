import type { StationId } from '../../config/stations'

/** One wave time ("12:05 PM") -> the stand-up time drivers on that wave attend. */
export type StandupTable = Record<string, string>

/* Current tables from Clifford (Dec 17 2026). They change in January 2027; dispatch can edit them in the board. */
export const STANDUP_DEFAULTS: Record<StationId, StandupTable> = {
  DII5: {
    '11:15 AM': '10:50 AM', '11:20 AM': '10:50 AM', '11:25 AM': '10:50 AM',
    '11:40 AM': '11:15 AM', '11:45 AM': '11:15 AM', '11:50 AM': '11:15 AM',
    '12:05 PM': '11:40 AM', '12:10 PM': '11:40 AM', '12:15 PM': '11:40 AM',
    '12:30 PM': '12:05 PM',   // Clifford Dec 19 2026
  },
  DII4: { '12:00 PM': '11:40 AM', '12:05 PM': '11:40 AM', '12:10 PM': '11:40 AM' },
}

/** "12:05 PM", "12:05PM", "12.05 pm" -> minutes after midnight, or null. */
export function timeMin(value: string): number | null {
  const m = String(value || '').match(/(\d{1,2})[:.](\d{2})\s*([AP])\.?M/i)
  if (!m) return null
  return (Number(m[1]) % 12 + (m[3].toUpperCase() === 'P' ? 12 : 0)) * 60 + Number(m[2])
}

export function timeLabel(min: number): string {
  const h = Math.floor(min / 60)
  const mm = min % 60
  return `${(h % 12) || 12}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export function normTime(value: string): string {
  const t = timeMin(value)
  return t === null ? String(value || '').trim() : timeLabel(t)
}

export function standupFor(wave: string, table: StandupTable): string {
  const key = normTime(wave)
  for (const [w, s] of Object.entries(table)) if (normTime(w) === key) return normTime(s)
  return ''
}

export interface StandupRoute { code: string; wave: string; pad: string; driver: string; van: string }
export interface StandupGroup { standup: string; waves: string[]; routes: StandupRoute[] }
export interface StandupSummary { groups: StandupGroup[]; noTable: string[]; noWave: string[] }

/** Routes with their wave -> one group per stand-up time, earliest first. Waves missing from the table are listed in noTable. */
export function buildStandup(routes: StandupRoute[], table: StandupTable): StandupSummary {
  const byStandup = new Map<string, StandupGroup>()
  const noTable = new Set<string>()
  const noWave: string[] = []
  for (const r of routes) {
    if (!r.wave) { noWave.push(r.code); continue }
    const wave = normTime(r.wave)
    const s = standupFor(wave, table)
    const key = s || 'Not set'
    if (!s) noTable.add(wave)
    let g = byStandup.get(key)
    if (!g) { g = { standup: key, waves: [], routes: [] }; byStandup.set(key, g) }
    if (!g.waves.includes(wave)) g.waves.push(wave)
    g.routes.push({ ...r, wave })
  }
  const order = (t: string) => timeMin(t) ?? 9999
  const groups = [...byStandup.values()].sort((a, b) => order(a.standup) - order(b.standup))
  for (const g of groups) {
    g.waves.sort((a, b) => order(a) - order(b))
    g.routes.sort((a, b) => order(a.wave) - order(b.wave) || a.driver.localeCompare(b.driver) || a.code.localeCompare(b.code))
  }
  return { groups, noTable: [...noTable].sort((a, b) => order(a) - order(b)), noWave: noWave.sort() }
}

function title(station: string, dateLabel: string) { return `${station} stand-up times · ${dateLabel}` }

export interface StandupLine { driver: string; standup: string; van: string }

/* What gets posted (Clifford, Dec 17 2026): every driver A to Z with only their stand-up time and van number.
   No route, no wave time, no launch pad. */
export function standupLines(summary: StandupSummary): StandupLine[] {
  return summary.groups.flatMap((g) => g.routes.map((r) => ({ driver: r.driver || 'No driver', standup: g.standup, van: r.van || 'No van' })))
    .sort((a, b) => a.driver.localeCompare(b.driver, 'en', { sensitivity: 'base' }))
}

/** Plain text for Discord. */
export function standupText(station: string, dateLabel: string, summary: StandupSummary): string {
  return [`**${title(station, dateLabel)}**`, '', ...standupLines(summary).map((l) => `${l.driver} · ${l.standup} · ${l.van}`)].join('\n')
}

/** Draws the list on a canvas (A to Z, split into columns of up to 25) and returns a PNG blob. Browser only. */
export async function standupPng(station: string, dateLabel: string, summary: StandupSummary): Promise<Blob> {
  const lines = standupLines(summary)
  const PER_COL = 25
  const cols = Math.max(1, Math.ceil(lines.length / PER_COL))
  const rows = Math.min(PER_COL, Math.max(1, lines.length))
  const FONT_NAME = 'bold 16px system-ui, -apple-system, Segoe UI, sans-serif'
  const FONT_INFO = '15px system-ui, -apple-system, Segoe UI, sans-serif'
  const probe = document.createElement('canvas').getContext('2d')
  const measure = (font: string, t: string) => { if (!probe) return t.length * 9; probe.font = font; return probe.measureText(t).width }
  const nameW = Math.ceil(Math.max(120, ...lines.map((l) => measure(FONT_NAME, l.driver))))
  const timeW = Math.ceil(Math.max(70, ...lines.map((l) => measure(FONT_NAME, l.standup))))
  const vanW = Math.ceil(Math.max(80, ...lines.map((l) => measure(FONT_INFO, l.van))))
  const colW = 12 + nameW + 20 + timeW + 20 + vanW + 12
  const rowH = 26
  const pad = 24
  const head = 70
  const w = Math.max(420, pad * 2 + cols * colW + (cols - 1) * 16)
  const h = head + 16 + rows * rowH + pad
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = w * scale
  canvas.height = h * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw the summary image.')
  ctx.scale(scale, scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#b5121b'
  ctx.fillRect(0, 0, w, 8)
  ctx.fillStyle = '#111111'
  ctx.font = 'bold 26px system-ui, -apple-system, Segoe UI, sans-serif'
  ctx.fillText(title(station, dateLabel), pad, 48)
  lines.forEach((l, i) => {
    const col = Math.floor(i / PER_COL)
    const x = pad + col * (colW + 16)
    const y = head + 16 + (i % PER_COL) * rowH
    if (i % 2 === 0) { ctx.fillStyle = '#f4f4f5'; ctx.fillRect(x, y - 18, colW, rowH) }
    ctx.fillStyle = '#111111'
    ctx.font = FONT_NAME
    ctx.fillText(l.driver, x + 12, y)
    ctx.fillStyle = '#b5121b'
    ctx.fillText(l.standup, x + 12 + nameW + 20, y)
    ctx.fillStyle = '#3f3f46'
    ctx.font = FONT_INFO
    ctx.fillText(l.van, x + 12 + nameW + 20 + timeW + 20, y)
  })
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the image.'))), 'image/png'))
}
