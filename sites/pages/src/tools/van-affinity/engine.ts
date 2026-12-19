export const VA_TYPES = ['EDV', 'XL', 'L', 'CDV'] as const
export type VanType = (typeof VA_TYPES)[number]
export const TYPE_NAME: Record<VanType, string> = { EDV: 'EDV', XL: 'Extra large', L: 'Large', CDV: 'CDV' }
export const VA_DEFAULTS = { windowDays: 30, minRuns: 1, nurseryTypes: ['XL', 'L'] as VanType[] }

export interface VaRouteInput { code: string; driver: string; tid: string; svc: string; nurseryLevel: number }
export interface VaFleetVan { vin4: string; name: string; type: VanType | ''; grounded: boolean; lastResort: boolean; unavailable: boolean; status: string; vin: string; vanNo?: string }
export interface VaHistory { date: string; tid: string; name: string; vin4: string }
export interface VaOverride { code: string; vin4: string; at: number }
export interface VaRule { kind: string; allowed: VanType[]; label: string }
export interface VaCand { vin4: string; runs: number; last: string }
export interface VaRow {
  code: string
  driver: string
  tid: string
  svc: string
  rule: VaRule
  top: Record<VanType, VaCand[]>
  cand: VaCand[]
  total: number
  vin4: string
  runs: number
  rank: number
  kind: string
  why: string
  flag: string
  override: boolean
  movedFor?: string
}
export interface VaSummary { routes: number; top: number; fallback: number; pool: number; lastResort: number; notCompliant: number; override: number; blank: number; unknownType: number }
export interface VaResult {
  rows: VaRow[]
  byVin: Record<string, VaFleetVan>
  owner: Record<string, string>
  notes: string[]
  window: { from: string; to: string }
  summary: VaSummary
}
export interface VaChoice { vin4: string; name: string; type: string; runs: number; disabled: boolean; state: string; holder: string }

export function normName(name: unknown): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, ' ')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function vanType(value: unknown): VanType | '' {
  const text = String(value || '').trim()
  if (!text) return ''
  const upper = text.toUpperCase()
  if (upper === 'EDV' || /RIVIAN|ELECTRIC/.test(upper)) return 'EDV'
  if (upper === 'CDV' || /CUSTOM DELIVERY/.test(upper)) return 'CDV'
  if (upper === 'XL' || /EXTRA LARGE/.test(upper)) return 'XL'
  if (upper === 'L' || /LARGE VAN/.test(upper)) return 'L'
  return ''
}

export function routeRule(route: { code?: string; svc?: string; nurseryLevel?: number }, cfg = VA_DEFAULTS): VaRule {
  const svc = String(route.svc || '')
  const code = String(route.code || '').toUpperCase()
  if (/^TX/.test(code) || /cycle\s*0/i.test(svc)) return { kind: 'CYCLE0', allowed: [], label: 'Cycle 0 (ignored)' }
  if (Number(route.nurseryLevel) > 0 || /nursery/i.test(svc)) return { kind: 'NURSERY', allowed: cfg.nurseryTypes.slice(), label: `Nursery${Number(route.nurseryLevel) > 0 ? ` L${Number(route.nurseryLevel)}` : ''}` }
  if (/on-?road experience/i.test(svc)) return { kind: 'NURSERY', allowed: cfg.nurseryTypes.slice(), label: 'On-Road Experience (nursery)' }
  const type = vanType(svc)
  if (type) return { kind: type, allowed: [type], label: `${TYPE_NAME[type]} route` }
  return { kind: 'UNKNOWN', allowed: [], label: svc || 'Unknown route type' }
}

export function driverKey(tid: string, name = ''): string {
  return tid ? `t:${String(tid).toUpperCase()}` : `n:${normName(name)}`
}

export function addDays(iso: string, n: number): string {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + n)
  return date.toISOString().slice(0, 10)
}

export function buildAffinity(history: VaHistory[], today: string, cfg = VA_DEFAULTS) {
  const from = addDays(today, -cfg.windowDays)
  const aff: Record<string, Record<string, { runs: number; last: string }>> = {}
  const seen: Record<string, 1> = {}
  for (const row of history || []) {
    const date = String(row.date || '').slice(0, 10)
    const vin = String(row.vin4 || '').trim()
    if (!date || !vin || date < from || date >= today) continue
    const keys: string[] = []
    if (row.tid) keys.push(driverKey(row.tid))
    if (row.name) keys.push(driverKey('', row.name))
    for (const key of keys) {
      const stamp = `${key}|${vin}|${date}`
      if (seen[stamp]) continue
      seen[stamp] = 1
      const bucket = aff[key] || (aff[key] = {})
      const entry = bucket[vin] || (bucket[vin] = { runs: 0, last: '' })
      entry.runs++
      if (date > entry.last) entry.last = date
    }
  }
  return { aff, from, to: addDays(today, -1) }
}

function histFor(affinity: ReturnType<typeof buildAffinity>['aff'], route: VaRouteInput) {
  let found = route.tid ? affinity[driverKey(route.tid)] : undefined
  if (!found || !Object.keys(found).length) found = affinity[driverKey('', route.driver)]
  return found || {}
}

function ranked(history: Record<string, { runs: number; last: string }>, fleetByVin: Record<string, VaFleetVan>, type: VanType): VaCand[] {
  return Object.keys(history)
    .filter((vin) => fleetByVin[vin] && fleetByVin[vin].type === type)
    .map((vin) => ({ vin4: vin, runs: history[vin]?.runs ?? 0, last: history[vin]?.last ?? '' }))
    .sort((a, b) => b.runs - a.runs || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0) || String(fleetByVin[a.vin4]?.name).localeCompare(String(fleetByVin[b.vin4]?.name)))
}

function vanState(van: VaFleetVan): 'grounded' | 'unavailable' | 'lastResort' | 'ok' {
  return van.grounded ? 'grounded' : van.unavailable ? 'unavailable' : van.lastResort ? 'lastResort' : 'ok'
}

function summarize(rows: VaRow[]): VaSummary {
  const summary: VaSummary = { routes: rows.length, top: 0, fallback: 0, pool: 0, lastResort: 0, notCompliant: 0, override: 0, blank: 0, unknownType: 0 }
  for (const row of rows) {
    if (row.kind === 'override') summary.override++
    else if (row.kind === 'manualBlank' || row.kind === 'conflictBlank') summary.blank++
    else if (row.kind === 'top' || row.kind === 'fallback' || row.kind === 'pool' || row.kind === 'lastResort' || row.kind === 'notCompliant' || row.kind === 'unknownType') summary[row.kind]++
  }
  return summary
}

export function recommend(input: { today: string; routes: VaRouteInput[]; fleet: VaFleetVan[]; history: VaHistory[]; overrides?: VaOverride[]; cfg?: Partial<typeof VA_DEFAULTS> }): VaResult {
  const cfg = { ...VA_DEFAULTS, ...input.cfg, nurseryTypes: input.cfg?.nurseryTypes ?? VA_DEFAULTS.nurseryTypes }
  const fleet = (input.fleet || []).filter((van) => van.vin4 && (VA_TYPES as readonly string[]).includes(van.type))
  const byVin: Record<string, VaFleetVan> = {}
  for (const van of fleet) byVin[van.vin4] = van
  const affinity = buildAffinity(input.history, input.today, cfg)
  const rows: VaRow[] = []
  for (const route of input.routes || []) {
    const rule = routeRule(route, cfg)
    if (rule.kind === 'CYCLE0') continue
    const history = histFor(affinity.aff, route)
    const top = {} as Record<VanType, VaCand[]>
    for (const type of VA_TYPES) top[type] = ranked(history, byVin, type)
    let cand: VaCand[] = []
    for (const type of rule.allowed) cand = cand.concat(top[type])
    cand.sort((a, b) => b.runs - a.runs || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0))
    const total = cand.reduce((sum, item) => sum + item.runs, 0)
    rows.push({ code: route.code, driver: route.driver, tid: route.tid || '', svc: route.svc || '', rule, top, cand, total, vin4: '', runs: 0, rank: -1, kind: '', why: '', flag: '', override: false })
  }
  rows.sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true }))
  const byCode: Record<string, VaRow> = {}
  for (const row of rows) byCode[row.code] = row
  const owner: Record<string, string> = {}
  function give(row: VaRow, vin4: string, kind: string, rank: number, runs: number) {
    row.vin4 = vin4
    row.kind = kind
    row.rank = rank
    row.runs = runs || 0
    owner[vin4] = row.code
  }
  const notes: string[] = []
  const ovByCode: Record<string, VaOverride> = {}
  for (const ov of (input.overrides || []).slice().sort((a, b) => (a.at || 0) - (b.at || 0))) if (byCode[ov.code]) ovByCode[ov.code] = ov
  Object.keys(ovByCode).map((code) => ovByCode[code]).filter((ov): ov is VaOverride => !!ov).sort((a, b) => (a.at || 0) - (b.at || 0)).forEach((ov) => {
    const row = byCode[ov.code]
    const van = byVin[ov.vin4]
    if (!row) return
    row.override = true
    if (!ov.vin4) { row.kind = 'manualBlank'; row.why = 'Dispatch chose no van'; return }
    if (!van) { row.override = false; notes.push(`${ov.code}: saved override ${ov.vin4} is no longer in the fleet list, so it was dropped.`); return }
    if (van.grounded || van.unavailable) { row.override = false; notes.push(`${ov.code}: saved override ${van.name} is now ${van.grounded ? 'grounded' : 'unavailable'}, so it was dropped.`); return }
    if (owner[ov.vin4]) {
      const prev = byCode[owner[ov.vin4] ?? '']
      if (prev) { prev.vin4 = ''; prev.kind = ''; prev.override = false; notes.push(`${prev.code}: saved override lost ${van.name} to a later override for ${ov.code}.`) }
    }
    const hc = row.cand.find((c) => c.vin4 === ov.vin4)
    give(row, ov.vin4, 'override', hc ? row.cand.indexOf(hc) : -1, hc ? hc.runs : 0)
    row.why = `Set by dispatch${van.lastResort ? ' (Last Resort van)' : ''}${offType(row, van)}`
  })
  const open = (row: VaRow) => !row.vin4 && !row.override && row.rule.allowed.length
  const pairs: { r: VaRow; c: VaCand; i: number }[] = []
  for (const row of rows) {
    if (!open(row)) continue
    row.cand.forEach((c, i) => { if (c.runs >= cfg.minRuns && byVin[c.vin4] && vanState(byVin[c.vin4]) === 'ok') pairs.push({ r: row, c, i }) })
  }
  pairs.sort((a, b) => b.c.runs - a.c.runs || (b.c.runs / (b.r.total || 1)) - (a.c.runs / (a.r.total || 1)) || a.i - b.i || (b.c.last > a.c.last ? 1 : b.c.last < a.c.last ? -1 : 0) || String(a.r.code).localeCompare(String(b.r.code), 'en', { numeric: true }))
  for (const pair of pairs) if (!pair.r.vin4 && !owner[pair.c.vin4]) give(pair.r, pair.c.vin4, pair.i === 0 ? 'top' : 'fallback', pair.i, pair.c.runs)
  function free(types: VanType[], lastResort: boolean) {
    return fleet.filter((van) => types.includes(van.type as VanType) && !owner[van.vin4] && !van.grounded && !van.unavailable && !!van.lastResort === lastResort)
      .sort((a, b) => types.indexOf(a.type as VanType) - types.indexOf(b.type as VanType) || String(a.name).localeCompare(String(b.name)))
  }
  function typeOrder(row: VaRow): VanType[] {
    if (row.rule.allowed.length < 2) return row.rule.allowed
    const sums: Record<string, number> = {}
    for (const type of row.rule.allowed) sums[type] = row.top[type].reduce((s, c) => s + c.runs, 0)
    return row.rule.allowed.slice().sort((a, b) => (sums[b] ?? 0) - (sums[a] ?? 0) || row.rule.allowed.indexOf(a) - row.rule.allowed.indexOf(b))
  }
  const rigidFirst = rows.filter((r) => r.rule.allowed.length === 1).concat(rows.filter((r) => r.rule.allowed.length !== 1))
  for (const row of rigidFirst) {
    if (!open(row)) continue
    const next = free(typeOrder(row), false)
    if (next[0]) give(row, next[0].vin4, 'pool', -1, 0)
  }
  for (const need of rows) {
    if (!open(need) || need.rule.allowed.length !== 1) continue
    const want = need.rule.allowed[0]
    if (!want) continue
    const flex = rows.filter((row) => {
      if (row === need || !row.vin4 || row.override || row.rule.allowed.length < 2 || !row.rule.allowed.includes(want)) return false
      const van = byVin[row.vin4]
      return van && van.type === want && !van.lastResort && !van.grounded && !van.unavailable
    }).sort((a, b) => (a.runs - b.runs) || String(b.code).localeCompare(String(a.code), 'en', { numeric: true }))
    for (let k = 0; k < flex.length && open(need); k++) {
      const row = flex[k]
      if (!row) continue
      const alts = free(typeOrder(row).filter((type) => type !== want), false)
      if (!alts.length || !alts[0]) continue
      const moved = row.vin4
      delete owner[moved]
      give(row, alts[0].vin4, 'pool', -1, 0)
      row.movedFor = need.code
      give(need, moved, 'pool', -1, 0)
    }
  }
  const lrPairs: { r: VaRow; c: VaCand; i: number }[] = []
  for (const row of rows) {
    if (!open(row)) continue
    row.cand.forEach((c, i) => { const van = byVin[c.vin4]; if (van?.lastResort && !van.grounded && !van.unavailable) lrPairs.push({ r: row, c, i }) })
  }
  lrPairs.sort((a, b) => b.c.runs - a.c.runs || a.i - b.i)
  for (const pair of lrPairs) if (!pair.r.vin4 && !owner[pair.c.vin4]) give(pair.r, pair.c.vin4, 'lastResort', pair.i, pair.c.runs)
  for (const row of rows) {
    if (!open(row)) continue
    const next = free(typeOrder(row), true)
    if (next[0]) give(row, next[0].vin4, 'lastResort', -1, 0)
  }
  for (const row of rows) {
    if (row.kind === 'override' || row.kind === 'manualBlank') continue
    if (!row.rule.allowed.length) { row.kind = 'unknownType'; row.flag = `Unknown route type "${row.rule.label}": pick by hand`; continue }
    const skipped: string[] = []
    const lim = row.rank >= 0 ? row.rank : row.cand.length
    for (let i = 0; i < lim; i++) {
      const c = row.cand[i]
      const van = c ? byVin[c.vin4] : undefined
      if (!c || !van) continue
      const state = vanState(van)
      const lab = `#${i + 1} ${van.name}`
      if (state === 'grounded') skipped.push(`${lab} grounded`)
      else if (state === 'unavailable') skipped.push(`${lab} ${van.status || 'not at this station'}`)
      else if (state === 'lastResort' && row.kind !== 'lastResort') skipped.push(`${lab} Last Resort`)
      else if (owner[c.vin4] && owner[c.vin4] !== row.code) {
        const other = byCode[owner[c.vin4] ?? '']
        if (other) skipped.push(`${lab} taken by ${other.driver} (${other.kind === 'override' ? 'set by dispatch' : `${other.runs} vs ${c.runs}`})`)
      }
    }
    const lead = skipped.length ? `${skipped.join('; ')} → ` : ''
    const assigned = byVin[row.vin4]
    if (row.kind === 'top') row.why = 'Top pick'
    else if (row.kind === 'fallback') row.why = `${lead}used #${row.rank + 1}`
    else if (row.kind === 'pool' && assigned) row.why = `${lead}${row.cand.length ? 'no familiar van free: ' : 'no history on this van type: '}free ${TYPE_NAME[assigned.type as VanType]} van${row.movedFor ? ` (moved from ${TYPE_NAME[row.rule.allowed.filter((t) => t !== assigned.type)[0] as VanType]} so ${row.movedFor} does not need a Last Resort van)` : ''}`
    else if (row.kind === 'lastResort' && assigned) row.why = `${lead}LAST RESORT van: every other ${TYPE_NAME[assigned.type as VanType]} van is taken`
    else {
      row.kind = 'notCompliant'
      row.flag = `Not service-type compliant: no ${row.rule.allowed.map((t) => TYPE_NAME[t]).join(' or ')} van available`
      row.why = lead.replace(/ → $/, '')
    }
  }
  return { rows, byVin, owner, notes, window: { from: affinity.from, to: affinity.to }, summary: summarize(rows) }
}

export function applyOverride(result: VaResult, code: string, vin4: string): { result: VaResult; blanked: { code: string; driver: string; van: string } | null; error?: string } {
  const row = result.rows.find((r) => r.code === code)
  if (!row) return { result, blanked: null, error: `Unknown route ${code}` }
  const van = vin4 ? result.byVin[vin4] : null
  if (vin4 && !van) return { result, blanked: null, error: 'Unknown van' }
  if (van && (van.grounded || van.unavailable)) return { result, blanked: null, error: `${van.name} is ${van.grounded ? 'grounded' : 'not available'}` }
  let blanked: { code: string; driver: string; van: string } | null = null
  if (row.vin4 && result.owner[row.vin4] === code) delete result.owner[row.vin4]
  if (vin4 && result.owner[vin4] && result.owner[vin4] !== code && van) {
    const other = result.rows.find((r) => r.code === result.owner[vin4])
    if (other) {
      blanked = { code: other.code, driver: other.driver, van: van.name }
      other.vin4 = ''
      other.runs = 0
      other.rank = -1
      other.kind = 'conflictBlank'
      other.override = false
      other.flag = `Blanked: ${van.name} was given to ${row.driver} (${row.code}) by dispatch. Pick another van.`
      other.why = ''
    }
  }
  row.override = true
  row.flag = ''
  if (vin4 && van) {
    const hc = row.cand.find((c) => c.vin4 === vin4)
    row.vin4 = vin4
    row.kind = 'override'
    row.rank = hc ? row.cand.indexOf(hc) : -1
    row.runs = hc ? hc.runs : 0
    row.why = `Set by dispatch${van.lastResort ? ' (Last Resort van)' : ''}${offType(row, van)}`
    result.owner[vin4] = code
  } else {
    row.vin4 = ''
    row.kind = 'manualBlank'
    row.runs = 0
    row.rank = -1
    row.why = 'Dispatch chose no van'
  }
  result.summary = summarize(result.rows)
  return { result, blanked }
}

/* Clifford Dec 18 2026: when no van of the route's type is free, dispatch may pick any van. The pick is kept and marked. */
function offType(row: VaRow, van: VaFleetVan): string {
  return row.rule.allowed.length && !row.rule.allowed.includes(van.type as VanType) ? ` · ${TYPE_NAME[van.type as VanType] ?? 'other'} van on a ${row.rule.label} route (different type)` : ''
}

/** Vans of other types, for when nothing of the route's type is free. */
export function otherChoicesFor(result: VaResult, code: string): VaChoice[] {
  const row = result.rows.find((r) => r.code === code)
  if (!row) return []
  return Object.keys(result.byVin).map((key) => result.byVin[key]).filter((van): van is VaFleetVan => !!van && !!van.type && !row.rule.allowed.includes(van.type as VanType))
    .map((van) => {
      const holder = result.owner[van.vin4] && result.owner[van.vin4] !== code ? result.rows.find((r) => r.code === result.owner[van.vin4]) : null
      return { vin4: van.vin4, name: van.name, type: van.type, runs: 0, disabled: !!(van.grounded || van.unavailable), state: van.grounded ? 'grounded' : van.unavailable ? (van.status || 'unavailable') : van.lastResort ? 'Last Resort' : '', holder: holder ? `${holder.driver} ${holder.code}` : '' }
    })
    .sort((a, b) => Number(a.disabled) - Number(b.disabled) || (Number(!!a.holder) - Number(!!b.holder)) || String(a.type).localeCompare(String(b.type)) || String(a.name).localeCompare(String(b.name)))
}

export function choicesFor(result: VaResult, code: string): VaChoice[] {
  const row = result.rows.find((r) => r.code === code)
  if (!row) return []
  const runs: Record<string, number> = {}
  for (const cand of row.cand) runs[cand.vin4] = cand.runs
  return Object.keys(result.byVin).map((key) => result.byVin[key]).filter((van): van is VaFleetVan => !!van && row.rule.allowed.includes(van.type as VanType))
    .map((van) => {
      const holder = result.owner[van.vin4] && result.owner[van.vin4] !== code ? result.rows.find((r) => r.code === result.owner[van.vin4]) : null
      return {
        vin4: van.vin4, name: van.name, type: van.type, runs: runs[van.vin4] || 0, disabled: !!(van.grounded || van.unavailable),
        state: van.grounded ? 'grounded' : van.unavailable ? (van.status || 'unavailable') : van.lastResort ? 'Last Resort' : '',
        holder: holder ? `${holder.driver} ${holder.code}` : '',
      }
    })
    .sort((a, b) => Number(a.disabled) - Number(b.disabled) || (b.runs - a.runs) || (Number(!!a.holder) - Number(!!b.holder)) || String(a.name).localeCompare(String(b.name)))
}

export function fleetFromRows(rows: Record<string, string>[], station: string): VaFleetVan[] {
  const truthy = (value: unknown) => String(value).toUpperCase() === 'TRUE'
  return (rows || []).filter((row) => String(row.station).toUpperCase() === station && row.vin4).map((row) => {
    const status = truthy(row.grounded)
      ? `Grounded${row.cortex_status === 'GROUNDED' ? ' (Cortex)' : row.signout_status ? ` (sign-out: ${row.signout_status})` : ''}`
      : truthy(row.unavailable) ? (row.unavailable_reason || 'Unavailable') : truthy(row.last_resort) ? 'Last Resort' : (row.signout_status || 'Operational')
    const rawVin = String(row.vin || '').trim()
    const fullVin = /^[A-HJ-NPR-Z0-9]{17}$/i.test(rawVin) && rawVin.slice(-4).toUpperCase() === String(row.vin4).toUpperCase() ? rawVin.toUpperCase() : ''
    return { vin4: String(row.vin4), name: row.van_name || `#${row.vin4}`, type: vanType(row.van_type), grounded: truthy(row.grounded), lastResort: truthy(row.last_resort), unavailable: truthy(row.unavailable), status, vin: fullVin, vanNo: /^\d{1,4}$/.test(String(row.van_no || '').trim()) ? String(Number(String(row.van_no).trim())) : '' }
  })
}

export function routesFromSnapshot(snap: { routes?: { code?: string; driver?: string; transporterIds?: string[]; svc?: string; serviceTypeName?: string; nurseryLevel?: number }[] } | null): VaRouteInput[] {
  return ((snap && snap.routes) || []).filter((route) => route.code && !/^TX/i.test(route.code)).map((route) => ({
    code: route.code || '',
    driver: route.driver || '',
    tid: route.transporterIds && route.transporterIds.length === 1 ? route.transporterIds[0] || '' : '',
    svc: route.svc || route.serviceTypeName || '',
    nurseryLevel: route.nurseryLevel || 0,
  }))
}
