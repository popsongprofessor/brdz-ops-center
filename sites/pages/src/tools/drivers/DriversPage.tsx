import { Fragment, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState } from '../../components/ui'
import { scriptGet, scriptPost } from '../../lib/appsScript'

const OWNERS = ['Cliff', 'Gerardo', 'Orlando', 'Sam', 'Drew']

interface ScoreDriver {
  driverId: string
  driver: string
  station: string
  severity: number
  reasons?: string[]
  reliability?: number | null
  awareness?: string
  nineRating?: string
  nineBasis?: string
  sqAvg?: number
  pace?: number | null
  recentPace?: number | null
  latestPace?: number | null
  rescuedPct?: number
  routeDays?: number
  notes?: string[]
  summary?: string
  reds?: string[]
  yellows?: string[]
  stationLabel?: string
}
interface ScoreData {
  drivers: ScoreDriver[]
  window?: { start: string; end: string; lastWeek?: string }
  rules?: { rescued?: number }
}
interface SavedRow {
  driver?: string
  station?: string
  owner?: string
  due_on?: string
  note?: string
  sentUrl?: string
  error?: string
  closed?: { on: string; reason: string; source?: string }
  greyed?: string
  greyReason?: string
  greyedWindow?: string
  added?: string
  addedWindow?: string
  reactivatedAt?: string
  stays?: number
  severityAtAdd?: number
  manual?: boolean
}
interface DriverState { rows: Record<string, SavedRow>; dismissed: Record<string, string> }

function emptyState(): DriverState { return { rows: {}, dismissed: {} } }
function todayDetroit() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' }) }
function minOver(value: number | null | undefined) { return value == null ? '—' : `${value > 0 ? '+' : ''}${Math.round(value)}` }

export function DriversPage() {
  const { station } = useStation()
  const [search] = useSearchParams()
  const wanted = search.get('driver') || ''
  const [both, setBoth] = useState(false)
  const [data, setData] = useState<ScoreData | null>(null)
  const [state, setState] = useState<DriverState>(emptyState)
  const [stateOk, setStateOk] = useState(false)
  const [status, setStatus] = useState('Loading driver data…')
  const [bad, setBad] = useState(false)
  const [closing, setClosing] = useState<string | null>(null)
  const [closeDate, setCloseDate] = useState(todayDetroit)
  const [closeReason, setCloseReason] = useState('')
  const [adding, setAdding] = useState('')

  useEffect(() => { void load(false) }, [])

  async function load(fresh: boolean) {
    setStatus(fresh ? 'Populating…' : 'Loading…')
    try {
      const [score, saved] = await Promise.all([
        scriptGet(SCRIPT.robot.url, SCRIPT.robot.key, 'drivers') as Promise<ScoreData>,
        scriptGet(SCRIPT.robot.url, SCRIPT.robot.key, 'driversState').catch(() => null) as Promise<DriverState | null>,
      ])
      setData(score)
      if (saved) {
        setState({ rows: saved.rows || {}, dismissed: saved.dismissed || {} })
        setStateOk(true)
        const window = score.window
        setStatus(window ? `Data window ${window.start} – ${window.end}.` : `${(score.drivers || []).length} drivers loaded.`)
        setBad(false)
      } else {
        setStateOk(false)
        setStatus('Driver data loaded, but the saved list could not be read. Nothing will be saved until Populate succeeds.')
        setBad(true)
      }
    } catch (error) {
      setStatus(`Could not load driver data: ${error instanceof Error ? error.message : 'failed'}`)
      setBad(true)
    }
  }

  const byId = useMemo(() => {
    const map = new Map<string, ScoreDriver>()
    for (const driver of data?.drivers || []) map.set(driver.driverId, driver)
    return map
  }, [data])

  function inScope(stn: string | undefined) { return both || stn === station }

  async function postOps(ops: Record<string, unknown>[]) {
    if (!stateOk) { setStatus('The saved list could not be read, so changes are not being saved. Press Populate and try again.'); setBad(true); return false }
    const result = await scriptPost(SCRIPT.robot.url, SCRIPT.robot.key, { type: 'driversState', ops, by: 'Operations Center' })
    const next = result.data as DriverState | undefined
    if (next?.rows) setState({ rows: next.rows, dismissed: next.dismissed || {} })
    setStatus(`Saved · ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)
    setBad(false)
    return true
  }

  function upsertLocal(id: string, fields: Partial<SavedRow>, driver?: ScoreDriver) {
    setState((current) => {
      const row = { ...(current.rows[id] || {}), driver: driver?.driver || current.rows[id]?.driver, station: driver?.station || current.rows[id]?.station, ...fields }
      return { ...current, rows: { ...current.rows, [id]: row } }
    })
  }

  async function populate() {
    if (!data || !stateOk) { setStatus('The saved list could not be read, so Populate did nothing.'); setBad(true); return }
    const win = data.window?.start || ''
    const week = data.window?.lastWeek || ''
    const now = new Date().toISOString()
    const ops: Record<string, unknown>[] = []
    const next: DriverState = { rows: { ...state.rows }, dismissed: { ...state.dismissed } }
    let added = 0
    let greyed = 0
    let active = 0
    for (const [id, row] of Object.entries(next.rows)) {
      if (row.closed) continue
      const driver = byId.get(id)
      const qualifies = !!(driver && driver.severity > 0)
      if (row.greyed && qualifies && driver) {
        const cleared = { ...row }
        delete cleared.greyed
        delete cleared.greyedWindow
        delete cleared.greyReason
        next.rows[id] = { ...cleared, added: now, addedWindow: win, reactivatedAt: now, stays: (row.stays || 1) + 1, severityAtAdd: driver.severity }
        ops.push({ op: 'ungrey', id, window: win, week, severity: driver.severity })
        active++
      } else if (!row.greyed && !qualifies && !row.manual) {
        const reason = driver ? 'No longer severity 1–3' : 'Not in the data this week (left or inactive)'
        next.rows[id] = { ...row, greyed: now, greyedWindow: win, greyReason: reason }
        ops.push({ op: 'grey', id, window: win, reason })
        greyed++
      }
    }
    for (const driver of data.drivers) {
      if (!driver.severity || !inScope(driver.station)) continue
      if (next.dismissed[driver.driverId] === win) continue
      if (next.rows[driver.driverId]) continue
      const fields = { driver: driver.driver, station: driver.station, added: now, addedWindow: win, severityAtAdd: driver.severity }
      next.rows[driver.driverId] = fields
      ops.push({ op: 'upsert', id: driver.driverId, fields })
      added++
    }
    setState(next)
    if (ops.length) await postOps(ops)
    const bits = [added ? `${added} added` : 'no new drivers', greyed ? `${greyed} greyed out` : '', active ? `${active} active again` : ''].filter(Boolean)
    setStatus(`Populated · ${bits.join(' · ')}${data.window ? ` · data window ${data.window.start} – ${data.window.end}` : ''}.`)
    setBad(false)
  }

  async function setFields(id: string, fields: Partial<SavedRow>) {
    upsertLocal(id, fields, byId.get(id))
    await postOps([{ op: 'upsert', id, fields }])
  }

  async function removeDriver(id: string) {
    const win = data?.window?.start || ''
    const prev = state.rows[id]
    if (!prev) return
    setState((current) => {
      const rows = { ...current.rows }
      delete rows[id]
      return { rows, dismissed: { ...current.dismissed, [id]: win } }
    })
    await postOps([{ op: 'dismiss', id, window: win }])
    setStatus(`${prev.driver || 'Driver'} removed for this data week. Populate will not re-add them until next week.`)
  }

  async function closeDriver(id: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(closeDate)) { setStatus('Pick the closed date.'); setBad(true); return }
    const reason = closeReason.trim().slice(0, 300) || 'Closed'
    const closed = { on: closeDate, reason, source: 'manual' }
    upsertLocal(id, { closed })
    setClosing(null)
    setCloseReason('')
    await postOps([{ op: 'close', id, on: closeDate, week: data?.window?.lastWeek || '', reason, source: 'manual', asanaGid: '' }])
  }

  async function reopen(id: string) {
    setState((current) => {
      const row = { ...current.rows[id] }
      delete row.closed
      return { ...current, rows: { ...current.rows, [id]: row } }
    })
    await postOps([{ op: 'reopen', id }])
  }

  async function send() {
    const rows = openIds.filter((id) => {
      const saved = state.rows[id]
      const driver = byId.get(id)
      return driver && !saved.sentUrl && saved.owner && !saved.greyed
    }).map((id) => {
      const driver = byId.get(id)!
      const saved = state.rows[id]!
      return { driverId: id, driver: driver.driver, station: driver.station, severity: driver.severity, reds: driver.reds || [], yellows: driver.yellows || [], owner: saved.owner, due_on: saved.due_on || '', note: saved.note || '', summary: driver.summary, windowStart: data?.window?.start || '' }
    })
    if (!rows.length) { setStatus('Pick an owner on the drivers you want sent.'); return }
    if (!window.confirm(`Create ${rows.length} to-do${rows.length === 1 ? '' : 's'} on the Cliff Assigned Tasks board in Asana?`)) return
    try {
      const result = await scriptPost(SCRIPT.robot.url, SCRIPT.robot.key, { type: 'driversAsana', by: 'Operations Center', rows })
      const results = (result.results as { driverId: string; ok?: boolean; url?: string; error?: string }[]) || []
      const next = { ...state, rows: { ...state.rows } }
      let ok = 0
      let failed = 0
      for (const item of results) {
        if (!next.rows[item.driverId]) continue
        if (item.ok) { next.rows[item.driverId] = { ...next.rows[item.driverId], sentUrl: item.url || 'https://app.asana.com/', error: undefined }; ok++ }
        else { next.rows[item.driverId] = { ...next.rows[item.driverId], error: item.error }; failed++ }
      }
      setState(next)
      setStatus(`${ok} sent to Asana${failed ? `, ${failed} need attention` : ''}.`)
      setBad(failed > 0)
    } catch (error) {
      setStatus(`Could not reach Asana: ${error instanceof Error ? error.message : 'failed'}`)
      setBad(true)
    }
  }

  const openIds = Object.keys(state.rows).filter((id) => {
    const saved = state.rows[id]!
    const driver = byId.get(id)
    return !saved.closed && inScope(driver?.station || saved.station)
  }).sort((a, b) => {
    const score = (id: string) => state.rows[id]?.greyed ? -2 : (byId.get(id)?.severity || -1)
    return score(b) - score(a) || (byId.get(a)?.driver || '').localeCompare(byId.get(b)?.driver || '')
  })
  const closedIds = Object.keys(state.rows).filter((id) => {
    const saved = state.rows[id]!
    const driver = byId.get(id)
    return saved.closed && inScope(driver?.station || saved.station)
  })
  const counts = [1, 2, 3].map((level) => (data?.drivers || []).filter((driver) => inScope(driver.station) && driver.severity === level).length)
  const addable = (data?.drivers || []).filter((driver) => inScope(driver.station) && !state.rows[driver.driverId])

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Planning', to: '/planning' }, { label: 'Driver Performance' }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Driver Performance · {both ? 'DII5 + DII4' : station}</h2>
        <div className="flex flex-wrap gap-2">
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={both} onChange={(event) => setBoth(event.target.checked)} />Both stations</label>
          <button type="button" className={btnPrimary} onClick={() => { void populate() }}>↻ Populate</button>
          <button type="button" className={btnPrimary} onClick={() => { void send() }}>Send to Asana</button>
        </div>
      </div>
      <p className="mb-3 max-w-4xl text-[var(--br-muted)]">High-urgency drivers at severity 1–3. Populate adds newly flagged drivers and greys out anyone who no longer qualifies. It never removes a row. Remove and Close are the only ways off the list.</p>
      <p className={`mb-3 text-[13px] ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{status}</p>
      <div className="mb-4 grid grid-cols-3 gap-3">
        {[3, 2, 1].map((level) => <div key={level} className="rounded-[14px] border border-[var(--br-line)] bg-white p-3"><div className="text-xs font-bold uppercase text-[var(--br-muted)]">Severity {level}</div><div className="text-3xl font-extrabold">{counts[level - 1]}</div></div>)}
      </div>
      <label className="mb-3 block text-sm font-bold">Add a driver
        <select className="ml-2 rounded border border-[var(--br-line)] px-2 py-1" value={adding} onChange={(event) => { const id = event.target.value; setAdding(''); const driver = byId.get(id); if (!driver || !stateOk) return; const fields = { driver: driver.driver, station: driver.station, added: new Date().toISOString(), addedWindow: data?.window?.start || '', severityAtAdd: driver.severity, manual: true }; setState((current) => ({ rows: { ...current.rows, [id]: fields }, dismissed: Object.fromEntries(Object.entries(current.dismissed).filter(([key]) => key !== id)) })); void postOps([{ op: 'undismiss', id }, { op: 'upsert', id, fields }]) }}>
          <option value="">Choose…</option>
          {addable.map((driver) => <option key={driver.driverId} value={driver.driverId}>{driver.driver} · {driver.station}</option>)}
        </select>
      </label>
      {openIds.length === 0 && !bad ? <EmptyState title="No drivers on the list." detail="Press Populate to add everyone at severity 1–3." /> : null}
      <div className="overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead><tr>{['', 'Driver', 'Station', 'Sev', '9mo / S&Q', 'Pace', 'Recent', 'Latest', 'Rel', 'Aware', 'Why', 'Owner', 'Due', 'Note', 'Asana'].map((heading) => <th key={heading} className="border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase text-[var(--br-muted)]">{heading}</th>)}</tr></thead>
          <tbody>
            {openIds.map((id) => {
              const driver = byId.get(id)
              const saved = state.rows[id]!
              const sent = !!saved.sentUrl
              const nine = driver?.nineBasis === 'sq' && driver.sqAvg != null ? `S&Q ${driver.sqAvg.toFixed(1)}%` : (driver?.nineRating || '')
              return (
                <Fragment key={id}>
                  <tr className={wanted === id ? 'bg-[#fff7f7]' : saved.greyed ? 'opacity-60' : ''}>
                    <td className="px-2 py-2 whitespace-nowrap">
                      <button type="button" className={btn} disabled={sent} title={sent ? 'Already sent to Asana: use Close instead' : 'Remove this driver from the list'} onClick={() => { void removeDriver(id) }}>Remove</button>
                      <button type="button" className={`${btn} ml-1`} onClick={() => { setClosing(id); setCloseDate(todayDetroit()); setCloseReason('') }}>Close</button>
                    </td>
                    <td className="px-2 py-2"><b>{driver?.driver || saved.driver || id}</b>{saved.greyed ? <span className="mt-1 block text-xs text-[var(--br-muted)]">Greyed out · {saved.greyReason || 'no longer qualifies'}</span> : null}{driver?.routeDays ? <span className="block text-xs text-[var(--br-muted)]">{driver.routeDays} route days{saved.manual ? ' · added by hand' : ''}</span> : !driver ? <span className="block text-xs text-[var(--br-muted)]">Not in this week's data.</span> : null}</td>
                    <td className="px-2 py-2">{driver?.station || saved.station}{driver?.stationLabel ? <span className="block text-xs text-[var(--br-muted)]">{driver.stationLabel}</span> : null}</td>
                    <td className="px-2 py-2 font-extrabold">{driver?.severity || '–'}</td>
                    <td className="px-2 py-2">{nine}</td>
                    <td className="px-2 py-2">{minOver(driver?.pace)}</td>
                    <td className="px-2 py-2">{minOver(driver?.recentPace)}</td>
                    <td className="px-2 py-2">{minOver(driver?.latestPace)}</td>
                    <td className="px-2 py-2">{driver?.reliability == null ? '—' : driver.reliability.toFixed(2)}</td>
                    <td className="px-2 py-2">{driver?.awareness || '—'}</td>
                    <td className="px-2 py-2 text-[var(--br-muted)]">{(driver?.reasons || []).join('; ')}</td>
                    <td className="px-2 py-2"><select aria-label={`Owner for ${driver?.driver || saved.driver || id}`} className="rounded border border-[var(--br-line)] px-1 py-1" value={saved.owner || ''} disabled={sent} onChange={(event) => { void setFields(id, { owner: event.target.value }) }}><option value="">—</option>{OWNERS.map((owner) => <option key={owner}>{owner}</option>)}</select></td>
                    <td className="px-2 py-2"><input type="date" aria-label={`Due date for ${driver?.driver || id}`} className="rounded border border-[var(--br-line)] px-1 py-1" value={saved.due_on || ''} disabled={sent} onChange={(event) => { void setFields(id, { due_on: event.target.value }) }} /></td>
                    <td className="px-2 py-2"><input className="w-36 rounded border border-[var(--br-line)] px-1 py-1" maxLength={300} placeholder="Decision / note" value={saved.note || ''} disabled={sent} onChange={(event) => { const note = event.target.value; upsertLocal(id, { note }) }} onBlur={(event) => { void postOps([{ op: 'upsert', id, fields: { note: event.target.value.slice(0, 300) } }]) }} /></td>
                    <td className="px-2 py-2">{saved.sentUrl ? <a href={saved.sentUrl} target="_blank" rel="noreferrer">Sent ✓</a> : saved.error ? <span className="font-bold text-[var(--br-bad)]">{saved.error}</span> : ''}</td>
                  </tr>
                  {closing === id ? (
                    <tr><td colSpan={15} className="bg-[#fafafa] px-2 py-2">
                      <b>Close {driver?.driver || saved.driver || id}</b>
                      <label className="ml-2 text-sm">closed date <input type="date" className="rounded border border-[var(--br-line)] px-1" value={closeDate} onChange={(event) => setCloseDate(event.target.value)} /></label>
                      <input className="ml-2 w-64 rounded border border-[var(--br-line)] px-2 py-1" placeholder="reason / note" value={closeReason} onChange={(event) => setCloseReason(event.target.value)} />
                      <button type="button" className={`${btnPrimary} ml-2`} onClick={() => { void closeDriver(id) }}>Close driver</button>
                      <button type="button" className={`${btn} ml-1`} onClick={() => setClosing(null)}>Cancel</button>
                    </td></tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      {closedIds.length ? (
        <section className="mt-6">
          <h3 className="mb-2 font-extrabold">Closed ({closedIds.length})</h3>
          <div className="overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
            <table className="w-full border-collapse text-sm">
              <thead><tr>{['Driver', 'Station', 'Closed', 'Reason', 'Owner', ''].map((heading) => <th key={heading} className="border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase text-[var(--br-muted)]">{heading}</th>)}</tr></thead>
              <tbody>
                {closedIds.map((id) => {
                  const saved = state.rows[id]!
                  const driver = byId.get(id)
                  return <tr key={id} className={wanted === id ? 'bg-[#fff7f7]' : ''}><td className="px-2 py-2 font-bold">{driver?.driver || saved.driver || id}</td><td className="px-2 py-2">{driver?.station || saved.station}</td><td className="px-2 py-2">{saved.closed?.on}</td><td className="px-2 py-2">{saved.closed?.reason}{saved.closed?.source === 'asana' ? ' · closed from Asana' : ''}</td><td className="px-2 py-2">{saved.owner || ''}</td><td className="px-2 py-2"><button type="button" className={btn} onClick={() => { void reopen(id) }}>Reopen</button></td></tr>
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  )
}
