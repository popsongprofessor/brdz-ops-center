import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { STATIONS, type StationId } from '../../config/stations'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState, Note } from '../../components/ui'
import { clock, dayIn, shortDate } from '../../lib/time'
import { loadVanAffinity } from '../van-affinity/api'
import { applyOverride, choicesFor, otherChoicesFor, TYPE_NAME, type VaChoice, type VaResult, type VanType } from '../van-affinity/engine'
import { dropOverride, loadOverrides, pruneOldOverrides, setOverride } from '../van-affinity/storage'
import { BoardStamp } from './stamp'
import { loadOcr } from './ocr'
import { NightRoster } from './NightRoster'
import { SwapsStep } from './SwapsStep'
import { loadDayOps, type DayOps } from './dayops'
import { parseCortexRead, planRefresh } from './cortex-refresh'
import { ToolFrame } from '../mount/ToolFrame'
import { buildStandup, normTime, STANDUP_DEFAULTS, standupFor, standupLines, standupPng, standupText, type StandupTable } from './standup'

/* Daily Dispatch Board. One page per station and day for the whole dispatch flow:
   1 night-before roster, 2 morning VTO/BUD, 3 swaps and vans, 4 route sheets and stand-up.
   Steps 1-4 all live on this page (Step 3 swaps added Dec 18 2026). */

interface StampMatch {
  summary: string
  fileName: string
  bytes: Uint8Array | null
  stationMismatch: string
  dateSeen: string
  waveOf: Record<string, string>
  pads: Record<string, { pad: string; guess: string; inferred: boolean; unknown: boolean }>
  unmatched: { page: number; code: string }[]
  check: { page: number; guess: string; why: string }[]
  noVan: string[]
  missingVin: { code: string; van: string }[]
  noDriver: string[]
  noSheet: string[]
  noRoute: number[]
  covered?: number[]
  blanks: number[]
}

const PADS: Record<StationId, string[]> = { DII4: ['GREEN', 'ORANGE', 'BLUE'], DII5: ['X', 'Y', 'Z'] }

function readJson<T>(key: string, fallback: T): T {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null') as T | null; return v ?? fallback } catch { return fallback }
}
function writeJson(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* full or blocked */ } }
const driverKey = (st: string, d: string) => `brdzBoard:drivers:${st}:${d}`
const padKey = (st: string, d: string) => `brdzBoard:pads:${st}:${d}`
const standupKey = (st: string) => `brdzBoard:standup:${st}`

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const STEPS = [
  { n: 1, name: 'Night-before roster', when: '5:30–7:00 PM', to: '', note: 'On this page' },
  { n: 2, name: 'VTO and BUD', when: 'by 8:45 AM', to: '', note: 'On this page' },
  { n: 3, name: 'Swaps and vans', when: 'after awards', to: '', note: 'On this page' },
  { n: 4, name: 'Route sheets and stand-up', when: 'by 9:30 AM', to: '', note: 'On this page' },
]

export function DispatchBoardPage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const [today, setToday] = useState(() => dayIn(Date.now(), cfg.tz))
  const [result, setResult] = useState<VaResult | null>(null)
  const [loadedAt, setLoadedAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ title: string; detail?: string; bad?: boolean } | null>(null)
  const [status, setStatus] = useState('')
  const [statusBad, setStatusBad] = useState(false)
  const [drivers, setDrivers] = useState<Record<string, string>>({})
  const [pads, setPads] = useState<Record<string, string>>({})
  const [table, setTable] = useState<StandupTable>(STANDUP_DEFAULTS[station])
  const [pdf, setPdf] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [stamp, setStamp] = useState<StampMatch | null>(null)
  const [stampBusy, setStampBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const [dayOps, setDayOps] = useState<DayOps | null>(null)
  const [step, setStep] = useState<1 | 2 | 3 | 4>(() => { const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: cfg.tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date())); return h >= 12 ? 1 : h < 9 ? 2 : 4 })

  useEffect(() => { pruneOldOverrides() }, [])
  useEffect(() => {
    const d = dayIn(Date.now(), STATIONS[station].tz)
    setToday(d)
    setResult(null); setMessage(null); setStatus(''); setPdf(null); setStamp(null); setDayOps(null)
    setDrivers(readJson(driverKey(station, d), {}))
    setPads(readJson(padKey(station, d), {}))
    setTable({ ...STANDUP_DEFAULTS[station], ...readJson(standupKey(station), {}) })   // new default waves show up even when dispatch saved edits
  }, [station])

  async function load() {
    if (busy) return
    setBusy(true); setMessage(null); setStatus('Reading routes, drivers and vans…'); setStatusBad(false)
    try {
      const [model, ops] = await Promise.all([loadVanAffinity(station, today, loadOverrides(station, today)), loadDayOps(station, today)])
      setResult(model.result)
      setDayOps(ops)
      setLoadedAt(model.builtAt)
      setStatus(`Loaded ${clock(model.builtAt, cfg.tz)} ${cfg.zone} · routes and drivers from the ${clock(model.snapAt, cfg.tz)} Cortex read · vans by affinity (last 30 days) · ${ops ? `waves and pads from Slack ${ops.file || 'day-of-ops sheet'}` : 'no Slack day-of-ops sheet yet: waves come from the route sheets PDF'}`)
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setStatus('')
      if (text === 'NO_ROUTES') setMessage({ title: "Today's routes aren't loaded yet.", detail: 'They come from the morning Cortex read. Try again after it runs.' })
      else if (text === 'NO_FLEET') setMessage({ title: `No van list for ${station} yet.`, detail: 'The Fleet tab is filled from the sign-out sheet each morning.', bad: true })
      else setMessage({ title: 'Could not read the data.', detail: text, bad: true })
    } finally { setBusy(false) }
  }

  function pickVan(code: string, vin4: string) {
    if (!result) return
    const out = applyOverride(result, code, vin4)
    if (out.error) { setStatus(out.error); setStatusBad(true); return }
    if (vin4) setOverride(station, today, code, vin4); else dropOverride(station, today, code)
    if (out.blanked) dropOverride(station, today, out.blanked.code)
    setStatus(out.blanked ? `${out.blanked.van} moved from ${out.blanked.driver} (${out.blanked.code}). Pick another van for ${out.blanked.code}.` : 'Van changed. Stamp the sheets again to print it.')
    setStatusBad(!!out.blanked)
    setResult({ ...out.result, rows: out.result.rows.slice() })
  }

  /* Step 4 failsafe (Clifford, Dec 22 2026): if last night's roster wasn't saved in Cortex, take today's drivers and vans from Edit
     Route Assignments (copied by the BRDZ Roster bookmark). A route with no van in Cortex keeps the van already on the board. */
  async function refreshFromCortex() {
    if (!result) { setStatus('Load today\'s list first, then refresh from Cortex.'); setStatusBad(true); return }
    let text = ''
    try { text = await navigator.clipboard.readText() } catch { /* no clipboard permission: ask */ }
    let read = parseCortexRead(text)
    if (!read) read = parseCortexRead(window.prompt('Paste what the BRDZ Roster bookmark copied from Cortex (press it on Cortex Dispatch for today with no roster copied):') || '')
    if (!read) { setStatus('Nothing from Cortex to use. On Cortex Dispatch for today, press the BRDZ Roster bookmark with no roster copied, then press Refresh from Cortex again.'); setStatusBad(true); return }
    if ((read.station && read.station !== station) || (read.date && read.date !== today)) {
      if (!window.confirm(`The Cortex copy is for ${read.station} ${read.date}, but this board is ${station} ${today}. Use it anyway?`)) return
    }
    const plan = planRefresh(read, result.rows, Object.values(result.byVin))
    const nextDrivers = { ...drivers }
    for (const r of result.rows) { const n = plan.drivers[r.code]; if (n === undefined) continue; if (n === r.driver) delete nextDrivers[r.code]; else nextDrivers[r.code] = n }
    setDrivers(nextDrivers); writeJson(driverKey(station, today), nextDrivers)
    let cur = result
    const errors: string[] = [], blanked = new Set<string>()
    let vansSet = 0
    for (const [code, vin4] of Object.entries(plan.vans)) {
      const row = cur.rows.find((r) => r.code === code)
      if (row && row.vin4 === vin4) { blanked.delete(code); continue }
      const out = applyOverride(cur, code, vin4)
      if (out.error) { errors.push(`${code}: ${out.error}`); continue }
      setOverride(station, today, code, vin4); vansSet++; blanked.delete(code)
      if (out.blanked) { dropOverride(station, today, out.blanked.code); blanked.add(out.blanked.code) }
      cur = out.result
    }
    setResult({ ...cur, rows: cur.rows.slice() })
    const bits = [`Refreshed from Cortex (${read.station} ${read.date}): ${Object.keys(plan.drivers).length} drivers, ${vansSet} vans changed`]
    if (plan.keptVan.length) bits.push(`${plan.keptVan.length} route${plan.keptVan.length === 1 ? '' : 's'} with no van in Cortex kept the board's van`)
    if (plan.unknownVan.length) bits.push(`not in ${station}'s van list, board van kept: ${plan.unknownVan.map((x) => `${x.code} (${x.van})`).join(', ')}`)
    if (blanked.size) bits.push(`now without a van (Cortex gave theirs to another route): ${[...blanked].join(', ')}`)
    if (errors.length) bits.push(`not changed: ${errors.join('; ')}`)
    if (plan.noDriver.length) bits.push(`no driver in Cortex yet: ${plan.noDriver.join(', ')}`)
    if (plan.notOnBoard.length) bits.push(`in Cortex but not on this list (press Reload): ${plan.notOnBoard.join(', ')}`)
    setStatus(bits.join('. ') + '. Stamp the sheets again to print the changes.')
    setStatusBad(!!(blanked.size || errors.length || plan.unknownVan.length))
  }

  function setDriver(code: string, name: string) {
    const next = { ...drivers }
    if (name.trim()) next[code] = name; else delete next[code]
    setDrivers(next)
    writeJson(driverKey(station, today), next)
  }

  function setPad(wave: string, pad: string) {
    const next = { ...pads }
    if (pad) next[wave] = pad; else delete next[wave]
    setPads(next)
    writeJson(padKey(station, today), next)
  }

  function setStandup(wave: string, value: string) {
    const next = { ...table, [wave]: value }
    setTable(next)
    writeJson(standupKey(station), next)
  }

  const assignments = useMemo(() => {
    if (!result) return {}
    const rows = result.rows.map((r) => ({ ...r, driver: drivers[r.code] ?? r.driver }))
    const out = BoardStamp.assignmentsFromRows(rows, result.byVin, {}) as Record<string, Record<string, unknown>>
    if (dayOps) for (const [code, a] of Object.entries(out)) { const w = dayOps.waveOf[code]; if (w) a.wave = w }
    return out
  }, [result, drivers, dayOps])
  /* wave and pad per route: the stamped PDF first, then the Slack day-of-ops sheet; a dispatcher's pad pick wins */
  const waveFor = (code: string) => { const c = code.toUpperCase(); const w = stamp?.waveOf[c] || dayOps?.waveOf[c] || ''; return w ? normTime(w) : '' }
  const padFor = (wave: string) => (wave ? (pads[wave] || dayOps?.pads[wave] || stamp?.pads[wave]?.pad || '') : '')

  async function runStamp(file: { name: string; bytes: Uint8Array }) {
    setStampBusy('Reading the PDF…'); setStamp(null)
    try {
      const [pdfjs, pdfLib] = await Promise.all([import('pdfjs-dist'), import('pdf-lib')])
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker
      const m = await BoardStamp.run({ pdfjsLib: pdfjs, PDFLib: pdfLib }, file.bytes, assignments, {
        selected: station, today, padOverrides: { ...(dayOps?.pads ?? {}), ...pads }, getOcr: loadOcr,
        onProgress: (i: number, n: number, kind?: string) => setStampBusy(kind === 'ocr-load' ? 'This PDF is a scan. Loading text recognition…' : kind === 'ocr' ? `Reading page ${i} of ${n}…` : `Opening page ${i} of ${n}…`),
      }) as StampMatch
      setStamp(m)
      if (m.bytes) download(new Blob([m.bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), m.fileName)
    } catch (err) {
      setStamp(null)
      setStatus(err instanceof Error ? err.message : 'Could not stamp the PDF.')
      setStatusBad(true)
    } finally { setStampBusy('') }
  }

  async function onFile(f: File) {
    const file = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }
    setPdf(file)
    await runStamp(file)
  }

  const waves = useMemo(() => {
    const set = new Set<string>([...Object.values(stamp?.waveOf ?? {}), ...Object.values(dayOps?.waveOf ?? {})].map(normTime))
    return [...set].sort((a, b) => (a < b ? -1 : 1)).sort((a, b) => (Date.parse(`2000/01/01 ${a}`) - Date.parse(`2000/01/01 ${b}`)))
  }, [stamp, dayOps])

  const standup = useMemo(() => {
    if (!result || (!stamp && !dayOps)) return null
    const routes = result.rows.map((r) => {
      const w = waveFor(r.code)
      const van = result.byVin[r.vin4]
      return { code: r.code, wave: w, pad: padFor(w), driver: drivers[r.code] ?? r.driver, van: van ? (van.vanNo ? `#${van.vanNo}` : van.name) : '' }   // stand-up list: van number only (Clifford Dec 17); name only when the number is unknown
    })
    return buildStandup(routes, table)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, stamp, dayOps, pads, drivers, table])

  const dateLabel = shortDate(today)

  /* Step 4c: post the stand-up image to the station's Discord channel through the BRDZ Robot bot (Clifford Dec 19 2026). */
  const postedKey = `brdzBoard:standupPosted:${station}:${today}`
  const [posting, setPosting] = useState(false)
  const [postMsg, setPostMsg] = useState<{ text: string; url?: string; bad?: boolean } | null>(null)
  const posted = !!readJson<{ at: number } | null>(postedKey, null)
  async function postStandup() {
    if (!standup || posting) return
    const before = readJson<{ at: number; url?: string } | null>(postedKey, null)
    if (!window.confirm(before ? `The stand-up was already posted at ${clock(before.at, cfg.tz)}. Post it again to Discord?` : `Post the ${station} stand-up list (${standupLines(standup).length} drivers) to Discord now?`)) return
    setPosting(true); setPostMsg(null)
    try {
      const form = new FormData()
      form.append('station', station)
      form.append('text', `**${station} stand-up times · ${dateLabel}**`)
      form.append('image', await standupPng(station, dateLabel, standup), `${station}-standup.png`)
      const res = await fetch('/api/standup-post', { method: 'POST', body: form })
      const j = await res.json().catch(() => ({})) as { ok?: boolean; url?: string; error?: string }
      if (!res.ok || !j.ok) throw new Error(j.error || `HTTP ${res.status}`)
      writeJson(postedKey, { at: Date.now(), url: j.url })
      setPostMsg({ text: `Posted ${clock(Date.now(), cfg.tz)} ${cfg.zone}`, url: j.url })
    } catch (err) {
      setPostMsg({ text: `Not posted: ${err instanceof Error ? err.message : String(err)}`, bad: true })
    } finally { setPosting(false) }
  }
  const issues = stamp ? stampIssues(stamp, today, station) : []

  /* Clifford Dec 18 2026: a button at the bottom of Steps 2 and 3 to move on. */
  const nextStep = (n: 3 | 4) => (
    <div className="mb-6 mt-3 flex justify-end">
      <button type="button" className={btnPrimary} onClick={() => { setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Next: Step {n} · {STEPS[n - 1]?.name} →</button>
    </div>
  )

  const listSection = (title: string, refresh = false) => (
      <section className="mb-5 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-extrabold">{title}</h3>
          <span className="flex flex-wrap gap-2">
            {refresh && result ? <button type="button" className={btn} disabled={busy} onClick={() => { void refreshFromCortex() }} title="Failsafe when last night's roster wasn't saved: takes drivers and vans from Cortex Edit Route Assignments">⇣ Refresh from Cortex</button> : null}
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => { void load() }}>{busy ? 'Reading…' : result ? '↻ Reload' : '▶ Load today'}</button>
          </span>
        </div>
        {refresh && result ? <p className="mb-2 text-[13px] text-[var(--br-muted)]">Drivers or vans wrong because last night's roster wasn't saved? On Cortex Dispatch for today, press the BRDZ Roster bookmark with no roster copied (it only reads Cortex), then press Refresh from Cortex. Routes with no van in Cortex keep the van shown here.</p> : null}
        <p className="mb-2 text-[13px] text-[var(--br-muted)]">Routes and drivers come from Cortex. Each driver gets their most-driven van of the route's type. Change a driver or van here and it goes on the stamped sheets and the stand-up list. Changes are kept in this browser for today.</p>
        <div className={`mb-2 min-h-[18px] text-[13px] ${statusBad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{status}</div>
        {message ? <EmptyState title={message.title} detail={message.detail} bad={message.bad} /> : null}
        {result ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>{['Route', 'Driver', 'Van', 'VIN', 'Wave', 'Pad', 'Stand-up'].map((h) => <th key={h} className="whitespace-nowrap border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]">{h}</th>)}</tr>
              </thead>
              <tbody>
                {result.rows.map((r) => {
                  const van = result.byVin[r.vin4]
                  const wave = waveFor(r.code)
                  const pad = padFor(wave)
                  const changed = drivers[r.code] !== undefined
                  return (
                    <tr key={r.code} className="border-b border-[var(--br-line)] last:border-0">
                      <td className="px-2 py-1.5 font-bold">{r.code}<div className="text-[11px] font-normal text-[var(--br-muted)]">{r.rule.label}</div></td>
                      <td className="px-2 py-1.5"><input aria-label={`Driver on ${r.code}`} className={`w-44 rounded border px-1.5 py-1 ${changed ? 'border-[var(--br-red)]' : 'border-[var(--br-line)]'}`} value={drivers[r.code] ?? r.driver} onChange={(e) => setDriver(r.code, e.target.value === r.driver ? '' : e.target.value)} /></td>
                      <td className="px-2 py-1.5">
                        <select aria-label={`Van on ${r.code}`} className={`max-w-56 rounded border px-1 py-1 ${r.override ? 'border-[var(--br-red)]' : 'border-[var(--br-line)]'} ${r.vin4 ? '' : 'font-bold text-[var(--br-bad)]'}`} value={r.vin4} onChange={(e) => pickVan(r.code, e.target.value)}>
                          <option value="">{r.vin4 ? 'No van' : 'No van: pick one'}</option>
                          {choicesFor(result, r.code).map((c) => <option key={c.vin4} value={c.vin4} disabled={c.disabled}>{vanChoiceLabel(result, r.code, c)}</option>)}
                          {/* No van of the route's type: dispatch may pick any van (Clifford Dec 18 2026). */}
                          {!r.vin4 || (van && !r.rule.allowed.includes(van.type as VanType)) ? (
                            <optgroup label="Other van types">
                              {otherChoicesFor(result, r.code).map((c) => <option key={c.vin4} value={c.vin4} disabled={c.disabled}>{vanChoiceLabel(result, r.code, c)}</option>)}
                            </optgroup>
                          ) : null}
                        </select>
                        {r.flag ? <div className="text-[11px] font-bold text-[var(--br-bad)]">{r.flag}</div> : r.why ? <div className="max-w-56 text-[11px] text-[var(--br-muted)]">{r.why}</div> : null}
                      </td>
                      <td className="px-2 py-1.5 font-mono">{van?.vin ? van.vin.slice(-4) : r.vin4 ? 'not on file' : '—'}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{wave || '—'}</td>
                      <td className="px-2 py-1.5">{pad || (wave ? <span className="font-bold text-[var(--br-bad)]">?</span> : '—')}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{wave ? (standupFor(wave, table) || <span className="font-bold text-[var(--br-bad)]">not set</span>) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="mt-2 text-[12px] text-[var(--br-muted)]">{dayOps ? `Wave and pad from the Slack day-of-ops sheet (${dayOps.routes} routes); the route sheets PDF fills any gaps.` : 'Wave, pad and stand-up fill in from the Slack day-of-ops sheet once it is posted, or after you stamp the route sheets below.'} Loaded {loadedAt ? clock(loadedAt, cfg.tz) : ''}.</p>
          </div>
        ) : null}
      </section>
  )

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'Daily Dispatch Board' }]} />
      <h2 className="text-[22px] font-extrabold">Daily Dispatch Board · {station} · {dateLabel}</h2>
      <p className="mb-4 max-w-4xl text-[var(--br-muted)]">One place for the day: who is on which route, in which van, on which wave and pad. Every pick can be changed by dispatch. Nothing on this page changes Cortex.</p>

      <ol className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        {STEPS.map((s) => (
          <li key={s.n} className={`rounded-[14px] border p-3 ${step === s.n ? 'border-[var(--br-red)] bg-[#fff5f5]' : 'border-[var(--br-line)] bg-white'}`}>
            <div className="text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]">Step {s.n} · {s.when}</div>
            <div className="font-extrabold">{s.name}</div>
            {s.to ? <Link className="text-sm text-[var(--br-red)] underline" to={s.to}>{s.note}</Link>
              : <button type="button" className="text-sm text-[var(--br-red)] underline" onClick={() => setStep(s.n as 1 | 2 | 3 | 4)}>{step === s.n ? 'Showing below' : 'Open'}</button>}
          </li>
        ))}
      </ol>

      {step === 1 ? <NightRoster station={station} /> : null}
      {step === 2 ? (
        <section className="mb-6">
          <h3 className="mb-1 text-lg font-extrabold">Step 2 · VTO and BUD</h3>
          <p className="mb-2 text-[13px] text-[var(--br-muted)]">Morning count, VTO and BUD spots, the #VTO announcement, and ranked replies. The awards you confirm here are used in Step 3.</p>
          <div className="overflow-hidden rounded-[14px] border border-[var(--br-line)]"><div className="mx-8 max-sm:mx-4"><ToolFrame tool={{ file: 'vto.html', hash: '/dispatch/vto', title: 'VTO' }} /></div></div>
          {nextStep(3)}
        </section>
      ) : null}
      {step === 3 ? (<>
        <SwapsStep station={station} today={today} routes={result ? result.rows.map((r) => ({ code: r.code, driver: r.driver, svc: r.svc })) : null} fleet={result ? Object.values(result.byVin) : []} picks={drivers} setDriver={(code, name) => { const orig = result?.rows.find((r) => r.code === code)?.driver ?? ''; setDriver(code, name === orig ? '' : name) }} onLoad={() => { void load() }} busy={busy} />
        {listSection('Step 3b · Vans')}
        {nextStep(4)}
      </>) : null}
      {step === 4 ? (<>
      {listSection("Step 4a · Today's list", true)}

      <section className="mb-5 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <h3 className="mb-1 text-lg font-extrabold">Step 4b · Stamp the route sheets</h3>
        <p className="mb-2 text-[13px] text-[var(--br-muted)]">Choose today's route sheets PDF. Each route's page gets the Big Red box: driver, wave, pad, van number and name, last 4 of the VIN, and a Big Red Says line. The PDF is read in this browser and never uploaded.</p>
        {!result ? <Note kind="warn">Load today's list first.</Note> : (
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${btnPrimary} ${stampBusy ? 'opacity-60' : ''}`}>
              {stampBusy ? 'Stamping…' : 'Choose the route sheets PDF'}
              <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={!!stampBusy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f) }} />
            </label>
            {pdf && !stampBusy ? <button type="button" className={btn} onClick={() => { void runStamp(pdf) }}>Stamp again with my changes</button> : null}
          </div>
        )}
        {stampBusy ? <p className="mt-2 text-sm text-[var(--br-muted)]" role="status">{stampBusy}</p> : null}
        {stamp ? (
          <div className="mt-3">
            <p className={`font-bold ${issues.some((i) => i.kind === 'bad') ? 'text-[var(--br-bad)]' : ''}`}>{stamp.stationMismatch ? 'Not stamped.' : stamp.summary}</p>
            {issues.length ? <ul className="mt-1 list-disc pl-5 text-sm">{issues.map((i) => <li key={i.text} className={i.kind === 'bad' ? 'text-[var(--br-bad)]' : ''}>{i.text}</li>)}</ul> : null}
            {stamp.bytes ? <button type="button" className={`${btn} mt-2`} onClick={() => stamp.bytes && download(new Blob([stamp.bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), stamp.fileName)}>Download {stamp.fileName}</button> : null}
          </div>
        ) : null}
        {waves.length ? (
          <div className="mt-4">
            <h4 className="font-bold">Pads by wave</h4>
            <p className="mb-1 text-[12px] text-[var(--br-muted)]">From the Slack day-of-ops sheet when it is posted, otherwise the usual pad for each wave time. Change one if needed, then press Stamp again.</p>
            <div className="flex flex-wrap gap-3">
              {waves.map((w) => (
                <label key={w} className="text-sm">{w}{' '}
                  <select className="rounded border border-[var(--br-line)] px-1 py-1" value={padFor(w)} onChange={(e) => setPad(w, e.target.value)}>
                    <option value="">Unknown (leave blank)</option>
                    {PADS[station].map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="mb-5 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <h3 className="mb-1 text-lg font-extrabold">Step 4c · Stand-up summary for Discord</h3>
        <p className="mb-2 text-[13px] text-[var(--br-muted)]">Every driver A to Z with their stand-up time (worked out from their wave) and van number. No routes, wave times or pads. This preview, the image and the copied text all match. Post it by 9:30 AM: Post to Discord sends the image to the station's stand-up channel.</p>
        <details className="mb-3">
          <summary className="cursor-pointer text-sm font-bold">Stand-up times by wave ({station})</summary>
          <div className="mt-2 flex flex-wrap gap-3">
            {[...new Set([...Object.keys(table), ...waves])].sort((a, b) => Date.parse(`2000/01/01 ${normTime(a)}`) - Date.parse(`2000/01/01 ${normTime(b)}`)).map((w) => (
              <label key={w} className="text-sm">{normTime(w)} wave →{' '}
                <input className="w-24 rounded border border-[var(--br-line)] px-1 py-0.5" value={table[w] || ''} placeholder="h:mm AM" onChange={(e) => setStandup(w, e.target.value)} />
              </label>
            ))}
          </div>
          <button type="button" className={`${btn} mt-2`} onClick={() => { setTable(STANDUP_DEFAULTS[station]); writeJson(standupKey(station), STANDUP_DEFAULTS[station]) }}>Reset to the standard times</button>
        </details>
        {!standup ? <Note>Load today's list once the Slack day-of-ops sheet is posted, or stamp the route sheets; the waves come from them.</Note> : (
          <>
            {standup.noTable.length ? <Note kind="bad">No stand-up time for wave {standup.noTable.join(', ')}. Add it above.</Note> : null}
            {standup.noWave.length ? <Note kind="warn">No wave found for {standup.noWave.join(', ')} (no page in the PDF).</Note> : null}
            <div className="mb-3 overflow-x-auto rounded-[12px] border border-[var(--br-line)] bg-[#fafafa] p-3">
              <table className="text-sm">
                <tbody>
                  {standupLines(standup).map((l, k) => (
                    <tr key={`${l.driver}-${k}`}><td className="pr-6 font-bold">{l.driver}</td><td className="pr-6 font-bold text-[var(--br-red)]">{l.standup}</td><td>{l.van}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} onClick={() => { void standupPng(station, dateLabel, standup).then((b) => download(b, `${station}-standup-${today}.png`)) }}>Download image</button>
              <button type="button" className={btn} onClick={() => { void navigator.clipboard.writeText(standupText(station, dateLabel, standup)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }) }}>{copied ? 'Copied' : 'Copy text for Discord'}</button>
              <button type="button" className={btnPrimary} disabled={posting} onClick={() => { void postStandup() }}>{posting ? 'Posting…' : posted ? 'Post again' : 'Post to Discord'}</button>
            </div>
            {postMsg ? <p className={`mt-2 text-[13px] ${postMsg.bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{postMsg.text}{postMsg.url ? <> · <a className="text-[var(--br-red)] underline" href={postMsg.url} target="_blank" rel="noreferrer">open in Discord</a></> : null}</p> : null}
          </>
        )}
      </section>
      </>) : null}
    </>
  )
}

function vanChoiceLabel(result: VaResult, code: string, c: VaChoice): string {
  const no = result.byVin[c.vin4]?.vanNo
  return `${no ? `#${no} ` : ''}${c.name} · ${TYPE_NAME[c.type as VanType] ?? c.type}${c.runs ? ` · ${c.runs} runs` : ''}${c.holder && c.holder !== code ? ` · on ${c.holder}` : ''}${c.state ? ` · ${c.state}` : ''}`
}

function stampIssues(m: StampMatch, today: string, station: string): { kind: 'bad' | 'warn' | ''; text: string }[] {
  const out: { kind: 'bad' | 'warn' | ''; text: string }[] = []
  const pages = (a: number[]) => `${a.length === 1 ? 'page' : 'pages'} ${a.join(', ')}`
  if (m.stationMismatch) return [{ kind: 'bad', text: `This PDF is for ${m.stationMismatch} but the board is on ${station}. Switch station or pick the right PDF.` }]
  if (m.dateSeen && m.dateSeen !== today) out.push({ kind: 'bad', text: `This PDF is dated ${m.dateSeen}, not today (${today}).` })
  if (m.check?.length) out.push({ kind: 'bad', text: `Check by hand (route not readable, no box): ${m.check.map((c) => `page ${c.page}${c.guess ? ` (looks like ${c.guess})` : ''}`).join('; ')}.` })
  if (m.unmatched.length) out.push({ kind: 'bad', text: `Not on today's list, so no box: ${m.unmatched.map((u) => `${u.code} (page ${u.page})`).join(', ')}.` })
  if (m.noVan.length) out.push({ kind: 'bad', text: `No van on ${m.noVan.join(', ')}: the box says NO VAN ASSIGNED.` })
  if (m.missingVin.length) out.push({ kind: 'bad', text: `No VIN on file for ${m.missingVin.map((x) => `${x.code} (${x.van})`).join(', ')}.` })
  const padGaps = Object.entries(m.pads).filter(([, p]) => !p.pad).map(([w]) => w)
  if (padGaps.length) out.push({ kind: 'warn', text: `Pad unknown for ${padGaps.join(', ')}: the PAD line is blank. Set it under Pads by wave and stamp again.` })
  if (m.noDriver.length) out.push({ kind: 'warn', text: `No driver on ${m.noDriver.join(', ')}.` })
  if (m.noSheet.length) out.push({ kind: 'warn', text: `On the list but no page in this PDF: ${m.noSheet.join(', ')}.` })
  if (m.noRoute.length) out.push({ kind: 'warn', text: `No route found on ${pages(m.noRoute)}: left as is.` })
  if (m.covered?.length) out.push({ kind: 'warn', text: `No empty space on ${pages(m.covered)}: the box covers part of the page.` })
  if (m.blanks.length) out.push({ kind: '', text: `Blank ${pages(m.blanks)} skipped.` })
  return out
}
