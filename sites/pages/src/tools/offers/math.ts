export const MAX_OFFERS_PER_WEEK = 15

export interface OfferSettings {
  flexUp: number
  sweeperRoutes: number
  buffer: number
  seasonal: number
  daysNormal: number
  daysPeak: number
  traineeRate: number
  offerRate: number
  routesPerFte: number
  leadWeeks: number
}

export interface OfferRoster {
  asOf: string
  realFte: number
  trainees: number
  offersInProgress: number
  attritionPerWeek: number
}

export interface OfferWeek { routes?: number; flex?: number; vto?: number; seasonal?: number; days?: number; offers?: number; peak?: boolean; src?: string }
export interface OfferStation { settings: OfferSettings; roster: OfferRoster; weeks: Record<string, OfferWeek> }

export interface OfferRow {
  key: string
  routes: number
  flex: number
  routesPerDay: number
  sweepers: number
  fteNeeded: number
  supply: number
  gap: number
  offers: number
  suggested: number
  suggestedRaw: number
  capped: boolean
  manual: number | null
  final: number
  week: OfferWeek
}

export function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function sundayOf(date: Date): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  next.setDate(next.getDate() - next.getDay())
  return next
}

function parseIso(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function weeksBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / (7 * 864e5))
}

export function phaseTrainees(weeksAhead: number): number {
  return weeksAhead <= 0 ? 0 : weeksAhead === 1 ? 0.5 : 1
}

export function phaseOffers(weeksAhead: number): number {
  return weeksAhead <= 1 ? 0 : weeksAhead === 2 ? 0.5 : 1
}

export function windowKeys(weeks: Record<string, OfferWeek>, todayKey: string): string[] {
  let last: string | null = null
  for (const key of Object.keys(weeks || {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && key >= todayKey && Number(weeks[key]?.routes) > 0 && (!last || key > last)) last = key
  }
  const out: string[] = []
  const cursor = parseIso(todayKey)
  for (let i = 0; i < 60; i++) {
    const key = isoDate(cursor)
    out.push(key)
    if (!last || key >= last) break
    cursor.setDate(cursor.getDate() + 7)
  }
  return out
}

export function computeOffers(station: OfferStation, today = new Date()): OfferRow[] {
  const settings = station.settings
  const roster = station.roster
  const keys = windowKeys(station.weeks, isoDate(sundayOf(today)))
  const asOf = sundayOf(parseIso(roster.asOf))
  const rows = keys.map((key) => {
    const week = station.weeks[key] || {}
    const routes = Number(week.routes) || 0
    const flex = week.flex === 0 || week.flex ? Number(week.flex) : Number(settings.flexUp)
    const routesPerDay = routes ? (routes + flex) / 7 : 0
    const sweepers = routes ? Math.round(routesPerDay / (Number(settings.sweeperRoutes) || 20)) : 0
    const perDay = routesPerDay + sweepers
    const vto = week.vto === 0 || week.vto ? Number(week.vto) : Number(settings.buffer)
    const seasonal = week.seasonal === 0 || week.seasonal ? Number(week.seasonal) : Number(settings.seasonal)
    const days = Number(week.days) > 0 ? Number(week.days) : Number(settings.daysNormal)
    const fteNeeded = perDay * (1 + vto / 100) * (1 + seasonal / 100) * 7 / days
    const ahead = weeksBetween(asOf, parseIso(key))
    const supply = Number(roster.realFte)
      + roster.trainees * settings.traineeRate / 100 * phaseTrainees(ahead)
      + roster.offersInProgress * settings.offerRate / 100 * phaseOffers(ahead)
      - roster.attritionPerWeek * Math.max(0, ahead + 1)
    return { key, routes, flex, routesPerDay, sweepers, fteNeeded, supply, gap: 0, offers: 0, suggested: 0, suggestedRaw: 0, capped: false, manual: null as number | null, final: 0, week }
  })
  const look = Math.max(1, Number(settings.leadWeeks) || 4)
  const rate = settings.offerRate / 100 || 0.5
  const made: { i: number; n: number }[] = []
  const landed = (k: number) => (k >= look ? 1 : 0)
  const extraAt = (t: number) => made.reduce((sum, item) => sum + item.n * rate * landed(t - item.i), 0)
  rows.forEach((row, index) => {
    let worst = 0
    for (let k = 1; k <= look; k++) {
      const target = rows[index + k]
      if (!target?.routes || !landed(k)) continue
      const gap = (target.supply + extraAt(index + k) - target.fteNeeded) / landed(k)
      if (gap < worst) worst = gap
    }
    row.suggestedRaw = worst < 0 ? Math.ceil(-worst / rate) : 0
    row.capped = row.suggestedRaw > MAX_OFFERS_PER_WEEK
    row.suggested = Math.min(row.suggestedRaw, MAX_OFFERS_PER_WEEK)
    row.manual = row.week.offers === 0 || row.week.offers ? Number(row.week.offers) : null
    row.offers = row.manual !== null ? row.manual : row.suggested
    if (row.offers) made.push({ i: index, n: row.offers })
  })
  rows.forEach((row, index) => {
    const extra = extraAt(index)
    row.gap = row.supply - row.fteNeeded
    row.final = row.supply + extra - row.fteNeeded
  })
  return rows
}

export function defaultStation(id: 'DII4' | 'DII5'): OfferStation {
  const dii5 = id === 'DII5'
  return {
    roster: { asOf: '2026-12-06', realFte: dii5 ? 161.75 : 56, trainees: dii5 ? 13 : 16, offersInProgress: dii5 ? 17 : 23, attritionPerWeek: dii5 ? 4.5 : 2.3 },
    settings: { flexUp: dii5 ? 21 : 0, sweeperRoutes: 20, buffer: 33, seasonal: 5, daysNormal: 4, daysPeak: 5, traineeRate: dii5 ? 85 : 80, offerRate: dii5 ? 50 : 40, routesPerFte: 3.2, leadWeeks: 4 },
    weeks: {},
  }
}
