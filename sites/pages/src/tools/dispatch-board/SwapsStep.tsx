import { useEffect, useMemo, useState } from 'react'
import { SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { btn, btnPrimary } from '../../components/ui'
import { fetchSheetObjects } from '../../lib/gviz'
import { nameKey } from './roster'
import { awardsKey, cortexTodo, EMPTY_AWARDS, planSwaps, scheduleToday, shiftPayload, swapPayload, type Awards, type SchedPerson } from './swaps'
import { CortexBookmark } from './CortexBookmark'
import { morningPractice, openPractice } from './practice'
import type { VaFleetVan } from '../van-affinity/engine'

function readJson<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback } catch { return fallback }
}
function writeJson(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* blocked */ } }
const sweepKey = (station: string, day: string) => `brdz-board:sweepers:${station}:${day}`

const th = 'whitespace-nowrap border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]'

export function SwapsStep(props: {
  station: StationId
  today: string
  routes: { code: string; driver: string; svc?: string }[] | null
  fleet?: VaFleetVan[]
  picks: Record<string, string>
  setDriver: (code: string, name: string) => void
  onLoad: () => void
  busy: boolean
}) {
  const { station, today, routes, picks, setDriver } = props
  const [awards, setAwards] = useState<Awards>(EMPTY_AWARDS)
  const [sweepers, setSweepers] = useState<string[]>([])
  const [sched, setSched] = useState<SchedPerson[] | null>(null)
  const [schedNote, setSchedNote] = useState('')
  const [addName, setAddName] = useState('')
  const [copied, setCopied] = useState(false)
  const [sent, setSent] = useState('')
  const [shiftSent, setShiftSent] = useState('')

  useEffect(() => {
    setAwards(readJson(awardsKey(station, today), EMPTY_AWARDS))
    setSweepers(readJson(sweepKey(station, today), []))
    const onMsg = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'brdz-awards') setAwards(readJson(awardsKey(station, today), EMPTY_AWARDS)) }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [station, today])

  async function loadSched() {
    setSchedNote('Reading today\'s Cortex schedule…')
    try {
      const rows = await fetchSheetObjects(SHEETS.lateRts, 'ScheduleHistory', { mustHave: 'driver' })
      const s = scheduleToday(rows, station, today)
      setSched(s)
      const at = rows.reduce((m, r) => (r.pulledat && r.pulledat > m ? r.pulledat : m), '')
      setSchedNote(s.length ? `${s.length} drivers on today's Cortex schedule${at ? ` (read ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})` : ''}.` : 'No Cortex schedule for today yet. It is read each morning from 7:30 AM ET.')
    } catch {
      setSched([])
      setSchedNote('The Cortex schedule tab is not there yet, so drivers without a route are unknown. Swaps can still be typed in.')
    }
  }

  useEffect(() => { void loadSched() }, [station, today])   // eslint-disable-line react-hooks/exhaustive-deps

  function saveAwards(next: Awards) { setAwards(next); writeJson(awardsKey(station, today), next) }
  function removeAward(kind: 'vto' | 'bud', name: string) { saveAwards({ ...awards, [kind]: awards[kind].filter((a) => nameKey(a.name) !== nameKey(name)) }) }
  function addAward(kind: 'vto' | 'bud') {
    const name = addName.trim()
    if (!name) return
    const other = kind === 'vto' ? 'bud' : 'vto'
    saveAwards({ at: Date.now(), [kind]: awards[kind].filter((a) => nameKey(a.name) !== nameKey(name)).concat({ name, manual: true }), [other]: awards[other].filter((a) => nameKey(a.name) !== nameKey(name)) } as unknown as Awards)
    setAddName('')
  }
  function toggleSweeper(name: string) {
    const next = sweepers.some((s) => nameKey(s) === nameKey(name)) ? sweepers.filter((s) => nameKey(s) !== nameKey(name)) : sweepers.concat(name)
    setSweepers(next); writeJson(sweepKey(station, today), next)
  }

  const plan = useMemo(() => routes ? planSwaps(routes, sched ?? [], awards, picks, sweepers) : null, [routes, sched, awards, picks, sweepers])
  const everyone = useMemo(() => {
    const names = new Map<string, string>()
    for (const p of sched ?? []) names.set(nameKey(p.name), p.name)
    for (const r of routes ?? []) if (r.driver) names.set(nameKey(r.driver), r.driver)
    return [...names.values()].sort((a, b) => a.localeCompare(b))
  }, [sched, routes])

  function applySuggestions() { plan?.needs.forEach((n) => { if (n.suggested && n.to) setDriver(n.code, n.to) }) }
  async function copySwaps() {
    if (!plan) return
    const p = swapPayload(plan, station, today)
    try { await navigator.clipboard.writeText(JSON.stringify(p)); setSent(`Copied ${p.rows.length} swap${p.rows.length === 1 ? '' : 's'}. In Cortex Edit Route Assignments for today, press the BRDZ Roster bookmark.`) } catch { setSent('Could not copy. Allow clipboard access and try again.') }
  }
  async function copyShifts() {
    if (!plan) return
    const p = shiftPayload(plan, station, today)
    try { await navigator.clipboard.writeText(JSON.stringify(p)); setShiftSent(`Copied ${p.rows.length} VTO / BUD change${p.rows.length === 1 ? '' : 's'}. On Cortex > Scheduling (Week view), press the BRDZ Roster bookmark.`) } catch { setShiftSent('Could not copy. Allow clipboard access and try again.') }
  }
  async function copyTodo() {
    if (!plan) return
    try { await navigator.clipboard.writeText(cortexTodo(plan)); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* blocked */ }
  }

  const awardList = (kind: 'vto' | 'bud', label: string) => (
    <div>
      <div className="mb-1 text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]">{label} ({awards[kind].length})</div>
      {awards[kind].length ? (
        <ul className="flex flex-wrap gap-1.5">
          {awards[kind].map((a) => (
            <li key={a.name} className="flex items-center gap-1 rounded-full border border-[var(--br-line)] bg-[#fafafa] px-2 py-0.5 text-sm">
              {a.name}{a.time ? <span className="text-[11px] text-[var(--br-muted)]">{a.time}</span> : null}{a.manual ? <span className="text-[11px] text-[var(--br-muted)]">added</span> : null}
              <button type="button" aria-label={`Remove ${a.name}`} className="ml-0.5 text-[var(--br-muted)] hover:text-[var(--br-bad)]" onClick={() => removeAward(kind, a.name)}>×</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-[var(--br-muted)]">None.</p>}
    </div>
  )

  return (
    <section className="mb-5 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-extrabold">Step 3a · Swaps</h3>
        <div className="flex gap-2">
          <button type="button" className={btn} onClick={() => { void loadSched() }}>↻ Schedule</button>
          <button type="button" className={btnPrimary} disabled={props.busy} onClick={props.onLoad}>{props.busy ? 'Reading…' : routes ? '↻ Reload routes' : '▶ Load today'}</button>
        </div>
      </div>
      <p className="mb-3 text-[13px] text-[var(--br-muted)]">Drivers awarded VTO or BUD come off their routes, and a rostered driver with no route takes each one. Pick or change anyone. Swaps carry into the van list, the stamped sheets and the stand-up. Nothing here changes Cortex: use the to-do list at the bottom.</p>
      <div className="mb-3 text-[13px] text-[var(--br-muted)]" role="status">{schedNote}</div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {awardList('vto', 'VTO awarded')}
        {awardList('bud', 'BUD awarded')}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-[var(--br-muted)]">Add by hand (e.g. VTO at stand-up):</span>
        <input list="brdz-everyone" aria-label="Driver to add" className="w-52 rounded border border-[var(--br-line)] px-1.5 py-1" value={addName} onChange={(e) => setAddName(e.target.value)} placeholder="Driver name" />
        <datalist id="brdz-everyone">{everyone.map((n) => <option key={n} value={n} />)}</datalist>
        <button type="button" className={btn} onClick={() => addAward('vto')}>+ VTO</button>
        <button type="button" className={btn} onClick={() => addAward('bud')}>+ BUD</button>
      </div>
      {!awards.vto.length && !awards.bud.length ? <p className="mb-3 text-sm text-[var(--br-muted)]">No awards yet. In Step 2, press Process, then "Confirm awards for Step 3".</p> : null}

      {!routes ? <p className="text-sm">Press <b>Load today</b> to read today's routes.</p> : plan ? (<>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-extrabold">Routes that need a new driver ({plan.needs.length})</h4>
          {plan.needs.some((n) => n.suggested) ? <button type="button" className={btn} onClick={applySuggestions}>Use the suggested drivers</button> : null}
        </div>
        {plan.needs.length ? (
          <div className="mb-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr>{['Route', 'Was', 'Why', 'New driver'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {plan.needs.map((n) => (
                  <tr key={n.code} className="border-b border-[var(--br-line)] last:border-0">
                    <td className="px-2 py-1.5 font-bold">{n.code}</td>
                    <td className="px-2 py-1.5">{n.from}</td>
                    <td className="px-2 py-1.5">{n.why}</td>
                    <td className="px-2 py-1.5">
                      <input list="brdz-free" aria-label={`New driver on ${n.code}`} className={`w-52 rounded border px-1.5 py-1 ${n.to ? (n.suggested ? 'border-dashed border-[var(--br-line)] text-[var(--br-muted)]' : 'border-[var(--br-line)]') : 'border-[var(--br-bad)]'}`}
                        value={n.suggested ? '' : n.to} placeholder={n.suggested ? `Suggested: ${n.to}` : 'Pick a driver'} onChange={(e) => setDriver(n.code, e.target.value)} />
                      {!n.to ? <div className="text-[11px] font-bold text-[var(--br-bad)]">No driver without a route left</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="brdz-free">{plan.free.map((n) => <option key={n} value={n} />)}</datalist>
          </div>
        ) : <p className="mb-4 text-sm text-[var(--br-muted)]">None: no awarded driver is on a route.</p>}

        <h4 className="mb-1 font-extrabold">Drivers without a route ({plan.leftover.length + sweepers.length})</h4>
        <p className="mb-1 text-[12px] text-[var(--br-muted)]">Tick sweepers. The rest are extras for VTO at stand-up.</p>
        {plan.leftover.length || sweepers.length ? (
          <ul className="mb-4 flex flex-wrap gap-1.5">
            {[...sweepers, ...plan.leftover].map((n) => (
              <li key={n} className="rounded-full border border-[var(--br-line)] bg-[#fafafa] px-2 py-0.5 text-sm">
                <label className="flex items-center gap-1"><input type="checkbox" checked={sweepers.some((s) => nameKey(s) === nameKey(n))} onChange={() => toggleSweeper(n)} />{n}{sweepers.some((s) => nameKey(s) === nameKey(n)) ? <span className="text-[11px] text-[var(--br-muted)]">sweeper</span> : null}</label>
              </li>
            ))}
          </ul>
        ) : <p className="mb-4 text-sm text-[var(--br-muted)]">{sched && sched.length ? 'None.' : 'Unknown until the Cortex schedule is read.'}</p>}
        {plan.scheduledBud.length ? <p className="mb-4 text-[12px] text-[var(--br-muted)]">Already on a BUD shift in Cortex: {plan.scheduledBud.join(', ')}.</p> : null}

        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-extrabold">Cortex to-do (Edit Route Assignments)</h4>
          <button type="button" className={btn} onClick={() => { void copyTodo() }}>{copied ? 'Copied' : 'Copy list'}</button>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={!plan.needs.some((n) => n.to)} onClick={() => { void copySwaps() }}>Approve & copy swaps for Cortex</button>
          <span className="text-[13px] text-[var(--br-muted)]" role="status">{sent}</span>
        </div>
        <p className="mb-2 text-[12px] text-[var(--br-muted)]">The bookmark puts each new driver on the route in Cortex and turns the row green. It never clicks Save.</p>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={!plan.blocks.length} onClick={() => { void copyShifts() }}>Approve & copy VTO / BUD for the Schedule page</button>
          <span className="text-[13px] text-[var(--br-muted)]" role="status">{shiftSent}</span>
        </div>
        <p className="mb-2 text-[12px] text-[var(--br-muted)]">After the swaps are saved, open Cortex &gt; Scheduling (Week view) and press the same bookmark. It checks each driver first (look only) and lists the changes. Press Go and it deletes each Driver shift and applies VTO or BUD. That page saves each change at once, so read the list before Go. New shifts post as drafts: publish to AtoZ as usual.</p>
        <div className="mb-3"><CortexBookmark /></div>
        <p className="mb-3 text-[13px]"><button type="button" className={btn} onClick={() => openPractice(morningPractice(station, today, (routes ?? []).map((r) => ({ code: r.code, svc: r.svc ?? '', driver: r.driver })), plan.free, props.fleet ?? []))}>Practice: open a practice Cortex page</button> <span className="text-[var(--br-muted)]">Today's routes and drivers in a copy of Edit Route Assignments. Copy the swaps, run the bookmark there; nothing reaches Amazon.</span></p>
        <pre className="whitespace-pre-wrap rounded border border-[var(--br-line)] bg-[#fafafa] p-2 text-[13px]">{cortexTodo(plan) || 'Nothing to change yet.'}</pre>
      </>) : null}
    </section>
  )
}
