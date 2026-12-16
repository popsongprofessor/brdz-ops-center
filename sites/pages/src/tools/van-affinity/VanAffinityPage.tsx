import { useEffect, useState } from 'react'
import { STATIONS, type StationId } from '../../config/stations'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState, Note, StatCard } from '../../components/ui'
import { clock, dayIn, shortDate } from '../../lib/time'
import { loadVanAffinity, type VanModel } from './api'
import { applyOverride, choicesFor, TYPE_NAME, VA_TYPES, type VaResult, type VaRow, type VanType } from './engine'
import { RouteSheets } from './RouteSheets'
import { dropOverride, loadOverrides, pruneOldOverrides, saveOverrides, setOverride } from './storage'

const KIND: Record<string, [string, string]> = {
  top: ['Top pick', 'top'],
  fallback: ['Next van', 'warn'],
  pool: ['Unfamiliar van', 'warn'],
  lastResort: ['Last Resort', 'bad'],
  notCompliant: ['Not compliant', 'bad'],
  override: ['Set by dispatch', 'ov'],
  manualBlank: ['No van (dispatch)', 'ov'],
  conflictBlank: ['Blanked', 'bad'],
  unknownType: ['Pick by hand', 'bad'],
}

interface BlankNote { code: string; driver: string; van: string; to: string }

export function VanAffinityPage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [statusBad, setStatusBad] = useState(false)
  const [message, setMessage] = useState<{ title: string; detail?: string; bad?: boolean } | null>(null)
  const [model, setModel] = useState<(VanModel & { station: StationId; date: string }) | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [highlight, setHighlight] = useState('')
  const [lastBlank, setLastBlank] = useState<BlankNote | null>(null)

  useEffect(() => { pruneOldOverrides() }, [])
  useEffect(() => { setModel(null); setMessage(null); setStatus('') }, [station])

  async function submit() {
    if (busy) return
    setBusy(true)
    setMessage(null)
    setLastBlank(null)
    setHighlight('')
    setStatus('Reading routes, vans and history…')
    setStatusBad(false)
    const today = dayIn(Date.now(), cfg.tz)
    try {
      const loaded = await loadVanAffinity(station, today, loadOverrides(station, today))
      const keep: Record<string, 1> = {}
      for (const row of loaded.result.rows) if (row.override) keep[row.code] = 1
      saveOverrides(station, today, loadOverrides(station, today).filter((ov) => keep[ov.code]))
      setModel({ ...loaded, station, date: today })
      setOpen({})
      setStatus(`Built ${clock(loaded.builtAt, cfg.tz)} ${cfg.zone} · routes from the ${clock(loaded.snapAt, cfg.tz)} Late RTS read · van status ${loaded.fleetAt ? `updated ${clock(loaded.fleetAt, cfg.tz)}${dayIn(Date.parse(loaded.fleetAt), cfg.tz) !== today ? ` on ${shortDate(dayIn(Date.parse(loaded.fleetAt), cfg.tz))}` : ''}` : 'unknown'} · history ${shortDate(loaded.result.window.from)}–${shortDate(loaded.result.window.to)} (${loaded.histDays} days)`)
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setStatus('')
      if (text === 'NO_ROUTES') setMessage({ title: "Today's routes aren't loaded yet.", detail: `They come from the Late RTS pre-loadout read (${station === 'DII5' ? '8:20 AM ET' : '9:20 AM CT'}). Press Submit again after that.` })
      else if (text === 'NO_FLEET') setMessage({ title: `No van list for ${station} yet.`, detail: 'The Fleet tab is filled from the sign-out sheet each morning.', bad: true })
      else setMessage({ title: 'Could not read the data.', detail: /not shared|missing/.test(text) ? `A sheet is not link-shared or a tab is missing (${text}).` : `Check the connection and press Submit again (${text}).`, bad: true })
    } finally {
      setBusy(false)
    }
  }

  function onPick(code: string, vin4: string) {
    if (!model) return
    const out = applyOverride(model.result, code, vin4)
    if (out.error) { setStatus(out.error); setStatusBad(true); setModel({ ...model }); return }
    setOverride(model.station, model.date, code, vin4)
    let blank: BlankNote | null = null
    let hl = ''
    if (out.blanked) {
      dropOverride(model.station, model.date, out.blanked.code)
      const row = model.result.rows.find((r) => r.code === code)
      blank = { code: out.blanked.code, driver: out.blanked.driver, van: out.blanked.van, to: `${row?.driver || ''} (${code})` }
      hl = out.blanked.code
    }
    setLastBlank(blank)
    setHighlight(hl)
    setStatusBad(false)
    setModel({ ...model, result: { ...out.result, rows: out.result.rows.slice() } })
  }

  function reset() {
    if (!model) return
    const n = loadOverrides(model.station, model.date).length
    if (!n) { setStatus('No overrides to reset.'); setStatusBad(false); return }
    if (!window.confirm(`Remove all ${n} van change${n === 1 ? '' : 's'} made today for ${model.station} and rebuild the list?`)) return
    saveOverrides(model.station, model.date, [])
    void submit()
  }

  const res = model?.result
  const renderedNotes = res && model ? buildNotes(res, model, lastBlank) : []

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'Van Affinity' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Van Affinity · {station}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} title="Remove every van change dispatch made today on this station" onClick={reset}>Reset overrides</button>
          <button type="button" className={btnPrimary} disabled={busy} title="Re-read routes, vans and history, and rebuild the whole list" onClick={() => { void submit() }}>{busy ? 'Reading…' : '▶ Submit'}</button>
        </div>
      </div>
      <p className="mb-3.5 max-w-4xl text-[var(--br-muted)]">Press <b>Submit</b> to build the full list for today: each driver gets the van they have driven most in the last 30 days, of the van type their route needs (EDV route = EDV, and so on; nursery and On-Road Experience routes = Extra large or Large). Grounded vans are never suggested. When two drivers want the same van, the one with more runs in it gets it and the other moves to their next van. Change any van in the Van column; nothing is assigned in Cortex.</p>
      <div className={`mb-3 min-h-[18px] text-[13px] ${statusBad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{status}</div>
      {renderedNotes.map((note) => <Note key={note.text} kind={note.kind}>{note.text}</Note>)}
      {message ? <EmptyState title={message.title} detail={message.detail} bad={message.bad} /> : null}
      {res && model ? (
        <>
          <RouteSheets result={res} station={model.station} date={model.date} />
          <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
            <StatCard k="Routes" v={res.summary.routes} />
            <StatCard k="Got their #1 van" v={res.summary.top} />
            <StatCard k="Next van" v={res.summary.fallback} />
            <StatCard k="Unfamiliar van" v={res.summary.pool} />
            <StatCard k="Last Resort" v={res.summary.lastResort} tone={res.summary.lastResort ? 'warn' : ''} />
            <StatCard k="Not compliant" v={res.summary.notCompliant + res.summary.unknownType} tone={res.summary.notCompliant + res.summary.unknownType ? 'alert' : ''} />
            <StatCard k="Set by dispatch" v={res.summary.override} />
            {res.summary.blank ? <StatCard k="Blank" v={res.summary.blank} tone="alert" /> : null}
          </div>
          <div className="mb-4 overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>{['Route', 'Driver', 'Route type', 'Van', 'Runs (30 d)', 'Why / flag', ''].map((h) => <th key={h || 'act'} className="whitespace-nowrap border-b border-[var(--br-line)] bg-[#fafafa] px-2.5 py-2 text-left text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]">{h}</th>)}</tr>
              </thead>
              <tbody>
                {res.rows.map((row) => (
                  <RowView key={row.code} row={row} result={res} open={!!open[row.code]} highlight={highlight === row.code} onPick={onPick} onToggle={() => setOpen((current) => ({ ...current, [row.code]: !current[row.code] }))} />
                ))}
              </tbody>
            </table>
          </div>
          <FreeAndGrounded result={res} />
          <p className="text-[12.5px] text-[var(--br-muted)]">Runs = days in the last 30 (not today) the driver did the pre-trip on that van, from Cortex Fleet inspections and the DVIC checks. Overrides are saved in this browser only and clear at midnight. Cycle 0 (TX) routes are left out. Nothing here assigns anything in Cortex.</p>
        </>
      ) : null}
    </>
  )
}

function buildNotes(res: VaResult, model: VanModel & { station: StationId; date: string }, lastBlank: BlankNote | null) {
  const notes: { text: string; kind: 'info' | 'warn' | 'bad' }[] = []
  const tz = STATIONS[model.station].tz
  if (lastBlank) notes.push({ text: `${lastBlank.code} ${lastBlank.driver} is now blank: ${lastBlank.van} was given to ${lastBlank.to}. Pick another van for ${lastBlank.code}.`, kind: 'bad' })
  const blanks = res.rows.filter((r) => r.kind === 'conflictBlank')
  if (blanks.length > (lastBlank ? 1 : 0)) notes.push({ text: `${blanks.length} row${blanks.length === 1 ? ' is' : 's are'} blank because their van was given to another driver: ${blanks.map((r) => `${r.code} ${r.driver}`).join(', ')}.`, kind: 'bad' })
  const nc = res.rows.filter((r) => r.kind === 'notCompliant')
  if (nc.length) notes.push({ text: `${nc.length} driver${nc.length === 1 ? '' : 's'} can't get a service-type compliant van: ${nc.map((r) => `${r.code} (${r.rule.allowed.join('/')})`).join(', ')}.`, kind: 'bad' })
  const lr = res.rows.filter((r) => r.kind === 'lastResort')
  if (lr.length) notes.push({ text: `${lr.length} Last Resort van${lr.length === 1 ? '' : 's'} used because every other van of that type is taken: ${lr.map((r) => `${r.code} ${res.byVin[r.vin4]?.name ?? ''}`).join(', ')}.`, kind: 'warn' })
  const lrOv = res.rows.filter((r) => r.kind === 'override' && r.vin4 && res.byVin[r.vin4]?.lastResort)
  if (lrOv.length) notes.push({ text: `${lrOv.length} Last Resort van${lrOv.length === 1 ? '' : 's'} set by dispatch: ${lrOv.map((r) => `${r.code} ${r.driver} ${res.byVin[r.vin4]?.name ?? ''}`).join(', ')}.`, kind: 'warn' })
  for (const note of res.notes) notes.push({ text: note, kind: 'warn' })
  if (model.fleetAt && dayIn(Date.parse(model.fleetAt), tz) !== model.date) notes.push({ text: `Van status is not from today (last updated ${shortDate(dayIn(Date.parse(model.fleetAt), tz))}). Grounded vans may be out of date.`, kind: 'warn' })
  if (!model.cortexAt || dayIn(Date.parse(model.cortexAt), tz) !== model.date) notes.push({ text: 'Grounded status today is from the sign-out sheet only (no Cortex Fleet read today).', kind: 'warn' })
  if (model.histDays < 10) notes.push({ text: `Only ${model.histDays} day${model.histDays === 1 ? '' : 's'} of van history so far, so many drivers will get unfamiliar vans.`, kind: 'warn' })
  return notes
}

function RowView({ row, result, open, highlight, onPick, onToggle }: { row: VaRow; result: VaResult; open: boolean; highlight: boolean; onPick: (code: string, vin4: string) => void; onToggle: () => void }) {
  const kind = KIND[row.kind] ?? ['', '']
  const tone = row.kind === 'conflictBlank' ? 'bg-[var(--br-bad-bg)]' : row.flag ? 'bg-[#fff7f7]' : ''
  const choices = row.rule.allowed.length ? choicesFor(result, row.code) : []
  return (
    <>
      <tr data-code={row.code} className={`${tone} ${highlight ? 'outline outline-2 outline-[var(--br-red)]' : ''}`}>
        <td className="whitespace-nowrap border-b border-[var(--br-line)] px-2.5 py-2">{row.code}</td>
        <td className="whitespace-nowrap border-b border-[var(--br-line)] px-2.5 py-2">{row.driver || '(no driver)'}</td>
        <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.rule.label}{row.rule.allowed.length > 1 ? ' · XL or L' : ''}</td>
        <td className="whitespace-nowrap border-b border-[var(--br-line)] px-2.5 py-2">
          {row.rule.allowed.length ? (
            <>
              <select aria-label={`Van for ${row.code}`} className="max-w-[280px] rounded-md border border-[var(--br-line)] bg-white px-1.5 py-1" value={row.vin4 || ''} onChange={(event) => onPick(row.code, event.target.value)}>
                <option value="">— no van —</option>
                {choices.map((choice) => (
                  <option key={choice.vin4} value={choice.vin4} disabled={choice.disabled}>
                    {choice.name} · {choice.vin4}{row.rule.allowed.length > 1 ? ` (${choice.type})` : ''}{choice.runs ? ` · ${choice.runs} run${choice.runs === 1 ? '' : 's'}` : ''}{choice.state ? ` · ${choice.state}` : ''}{choice.holder ? ` · now with ${choice.holder}` : ''}
                  </option>
                ))}
              </select>
              {row.vin4 && result.byVin[row.vin4]?.lastResort ? <span className="ml-1.5 inline-block rounded-full bg-[var(--br-bad-bg)] px-2 py-0.5 text-xs font-bold text-[var(--br-bad)]" title="This van is marked Last Resort on the sign-out sheet">Last Resort</span> : null}
            </>
          ) : <span className="text-[13px] font-bold text-[var(--br-bad)]">Pick by hand</span>}
        </td>
        <td className="whitespace-nowrap border-b border-[var(--br-line)] px-2.5 py-2 text-right tabular-nums">{row.vin4 ? (row.runs ? row.runs : '0') : ''}</td>
        <td className="border-b border-[var(--br-line)] px-2.5 py-2">
          {kind[0] ? <span className={`mr-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${pill(kind[1])}`}>{kind[0]}</span> : null}
          {row.flag ? <div className="text-[13px] font-bold text-[var(--br-bad)]">{row.flag}</div> : null}
          {row.why && row.kind !== 'top' ? <div className="text-[13px] text-[var(--br-muted)]">{row.why}</div> : null}
        </td>
        <td className="whitespace-nowrap border-b border-[var(--br-line)] px-2.5 py-2">
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-extrabold text-[var(--br-red)]" onClick={onToggle}>{open ? 'Hide top 3' : 'Top 3'}</button>
        </td>
      </tr>
      {open ? (
        <tr className="bg-[#fafafa]">
          <td colSpan={7} className="border-b border-[var(--br-line)] px-2.5 py-2">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
              {VA_TYPES.map((type) => (
                <div key={type}>
                  <b className="mb-0.5 block text-xs uppercase tracking-wide text-[var(--br-muted)]">{TYPE_NAME[type]}{row.rule.allowed.includes(type) ? ' (fits this route)' : ''}</b>
                  {row.top[type].length === 0 ? <span className="text-[13px] text-[var(--br-muted)]">No runs in 30 days</span> : (
                    <ol className="m-0 pl-4 text-[13px]">
                      {row.top[type].slice(0, 3).map((cand) => {
                        const van = result.byVin[cand.vin4]
                        const holder = result.owner[cand.vin4] && result.owner[cand.vin4] !== row.code ? result.owner[cand.vin4] : ''
                        return <li key={cand.vin4}>{van?.name} · {cand.runs} run{cand.runs === 1 ? '' : 's'}, last {shortDate(cand.last)}{van?.grounded ? ' · grounded' : van?.unavailable ? ` · ${van.status}` : van?.lastResort ? ' · Last Resort' : ''}{row.vin4 === cand.vin4 ? ' · on this row' : holder ? ` · with ${holder}` : ''}</li>
                      })}
                    </ol>
                  )}
                </div>
              ))}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

function FreeAndGrounded({ result }: { result: VaResult }) {
  const free = Object.values(result.byVin).filter((van) => van && !result.owner[van.vin4] && !van.grounded && !van.unavailable)
  const bad = Object.values(result.byVin).filter((van) => van && (van.grounded || van.unavailable || van.lastResort))
    .sort((a, b) => Number(b.grounded) - Number(a.grounded) || Number(b.unavailable) - Number(a.unavailable) || VA_TYPES.indexOf(a.type as VanType) - VA_TYPES.indexOf(b.type as VanType) || a.name.localeCompare(b.name))
  return (
    <>
      {free.length ? (
        <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
          <h3 className="text-base font-extrabold">Free vans</h3>
          <p className="mb-2 text-[13px] text-[var(--br-muted)]">Not given to anyone on this list. Use these when a row is blank.</p>
          {VA_TYPES.map((type) => {
            const list = free.filter((van) => van.type === type)
            if (!list.length) return null
            return <p key={type}><b>{TYPE_NAME[type]} ({list.length}): </b>{list.map((van) => `${van.name}${van.lastResort ? ' (Last Resort)' : ''}`).join(', ')}</p>
          })}
        </section>
      ) : null}
      <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <h3 className="text-base font-extrabold">Vans the tool will not suggest</h3>
        <p className="mb-2 text-[13px] text-[var(--br-muted)]">Grounded (Cortex Fleet, or "Down" on the sign-out sheet), on loan to the other station, or not on the sign-out sheet. Last Resort vans are used only after every other van of that type is taken.</p>
        {bad.length === 0 ? <span className="text-[13px] text-[var(--br-muted)]">None today.</span> : (
          <div className="flex flex-wrap gap-1.5">
            {bad.map((van) => <span key={van.vin4} className={`rounded-full px-2 py-0.5 text-xs font-bold ${van.grounded ? 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]' : 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]'}`}>{van.name} · {van.type} · {van.status}{van.lastResort && result.owner[van.vin4] ? ' (in use)' : ''}</span>)}
          </div>
        )}
      </section>
    </>
  )
}

function pill(kind: string): string {
  if (kind === 'top') return 'bg-[var(--br-good-bg)] text-[var(--br-good)]'
  if (kind === 'warn') return 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]'
  if (kind === 'bad') return 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]'
  if (kind === 'ov') return 'bg-[var(--br-info-bg)] text-[var(--br-info)]'
  return 'bg-[#f3f4f6] text-[#374151]'
}
