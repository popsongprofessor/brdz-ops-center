import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { STATIONS } from '../../config/stations'
import { POLL_MS } from '../../config/timing'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState, Note, Panel, StatCard } from '../../components/ui'
import { noRouteDay } from '../../lib/holidays'
import { longDate, nowClock, todayIn } from '../../lib/time'
import { usePolling } from '../../lib/usePolling'
import { dvicCheckId, dvicTextId, readDvicSettled, submitDvicRequest } from './api'
import {
  buildRequests,
  DVIC_STATIONS,
  ensureSignature,
  fillTemplate,
  routeLabel,
  textInfo,
  textStatusLabel,
  type DvicPerson,
  type DvicRead,
  type DvicRequest,
} from './logic'

const BY_KEY = 'dvicSentBy'

function loadBy(): string {
  try { return localStorage.getItem(BY_KEY) || '' } catch { return '' }
}

export function DvicPage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const extra = DVIC_STATIONS[station]
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('')
  const [statusBad, setStatusBad] = useState(false)
  const [error, setError] = useState('')
  const [read, setRead] = useState<DvicRead | null>(null)
  const [today, setToday] = useState('')
  const [modal, setModal] = useState<{ row: DvicPerson; reason: string } | null>(null)
  const [message, setMessage] = useState('')
  const [by, setBy] = useState(loadBy)
  const [modalErr, setModalErr] = useState('')
  const [sending, setSending] = useState(false)
  const [lastRequest, setLastRequest] = useState(0)

  const refreshQuiet = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    let live = true
    const day = todayIn(cfg.tz)
    setToday(day)
    setLoading(true)
    readDvicSettled(station, day)
      .then((result) => {
        if (!live) return
        setRead(result)
        setError('')
        setStatus(`Read ${nowClock(cfg.tz, true)} ${cfg.zone} · ${longDate(day)}`)
        setStatusBad(false)
      })
      .catch(() => {
        if (!live) return
        setRead(null)
        setError('Could not read the DVIC data.')
        setStatus('')
      })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [station, cfg.tz, cfg.zone, tick])

  usePolling(refreshQuiet, POLL_MS.dvic, !loading && !modal)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setModal(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const reqs: DvicRequest[] = read ? buildRequests(read.reqRows, read.statRows, station, cfg.tz) : []
  const canWrite = !!(read && read.requestsOk)
  const holiday = today ? noRouteDay(today) : ''
  const pending = reqs.filter((r) => r.type === 'check' && (r.state === 'queued' || r.state === 'running')).sort((a, b) => b.ms - a.ms)[0]
  const snap = read?.snap ?? null

  async function onRefresh() {
    if (loading) return
    setLoading(true)
    const pend = reqs.some((r) => r.type === 'check' && (r.state === 'queued' || r.state === 'running'))
    if (canWrite && !pend && !holiday && Date.now() - lastRequest > 60_000) {
      const at = Date.now()
      setLastRequest(at)
      try {
        await submitDvicRequest({
          request_id: dvicCheckId(),
          type: 'check',
          station,
          requested_by: loadBy(),
          client_epoch: at,
        })
      } catch {
        setStatus('Could not file the check request. Showing the latest saved numbers.')
        setStatusBad(true)
      }
    }
    setTick((n) => n + 1)
  }

  function openModal(row: DvicPerson, reason: string) {
    setModal({ row, reason })
    setMessage(fillTemplate(reason, row))
    setBy(loadBy())
    setModalErr('')
  }

  async function sendText() {
    if (!modal || sending) return
    const trimmed = message.trim()
    const who = by.trim()
    if (trimmed.length < 10) { setModalErr('Write a message first.'); return }
    if (!who) { setModalErr('Add your name so we know who sent it.'); return }
    const msg = ensureSignature(trimmed)
    try { localStorage.setItem(BY_KEY, who) } catch { /* ignore */ }
    setSending(true)
    setModalErr('')
    try {
      await submitDvicRequest({
        request_id: dvicTextId(),
        type: 'text',
        station,
        driver_name: modal.row.name,
        route_code: modal.row.routeCode,
        reason: modal.reason,
        message: msg,
        requested_by: who,
        client_epoch: Date.now(),
      })
      setStatus(`Text queued for ${modal.row.name}. Lucy sends it within about 5 minutes; the status shows next to the driver.`)
      setStatusBad(false)
      setModal(null)
      setTick((n) => n + 1)
    } catch (err) {
      const text = err instanceof Error ? err.message : 'try again'
      setModalErr(`Not queued: ${text}. Check the driver's row before trying again.`)
    } finally {
      setSending(false)
    }
  }

  function textCell(row: DvicPerson, reason: string) {
    const info = textInfo(reqs, row.name, row.sweeper ? '' : row.routeCode, canWrite)
    const pill = info.last ? textStatusLabel(info.last.state, info.last.at, cfg.tz) : null
    return (
      <td className="border-b border-[var(--br-line)] px-2.5 py-2">
        <button type="button" className={`${btn} px-2.5 py-1 text-[13px]`} disabled={!!info.block} title={info.block || undefined} onClick={() => openModal(row, reason)}>Text</button>
        {pill && info.last ? (
          <span title={info.last.detail || undefined} className={`ml-2 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${pill.cls === 'sent' ? 'bg-[var(--br-good-bg)] text-[var(--br-good)]' : pill.cls === 'wait' ? 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]' : 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]'}`}>{pill.label}</span>
        ) : null}
      </td>
    )
  }

  let body = null
  if (loading && !read && !error) body = <EmptyState title="Loading today's DVIC check…" />
  else if (error) body = <EmptyState title={error} detail="Press Refresh to try again." bad />
  else if (holiday) body = <EmptyState title={`No routes today (${holiday}).`} detail="No DVIC checks run on this day." />
  else if (read?.incomplete) body = <EmptyState title="The latest check is still being saved." detail="Press Refresh in a few seconds." />
  else if (!snap) body = <EmptyState title="No DVIC check yet today." detail={`The first automatic check runs at ${extra.first}. Press Refresh to ask for one.`} />
  else if (snap.status === 'failed') body = <EmptyState title={`The ${snap.checkedLocal} DVIC check failed.`} detail={`${snap.reason ? `${snap.reason}. ` : ''}Press Refresh to try again.`} bad />
  else {
    const c = snap.counts
    body = (
      <>
        <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
          <StatCard k="Pre-trips 90s or longer" v={`${c.over90}/${c.preTrips}`} s={`as of ${snap.checkedLocal}`} tone="hot" />
          <StatCard k="Route drivers inspected" v={`${c.routeDriversInspected} of ${c.routes}`} s={`plus ${c.sweepers} sweeper${c.sweepers === 1 ? '' : 's'}`} />
          <StatCard k="Under 90 seconds" v={String(c.under90)} tone={c.under90 ? 'alert' : 'ok'} />
          <StatCard k="Duration unavailable" v={String(c.unavailable)} />
          <StatCard k="Not yet inspected" v={String(c.notInspected)} s="route drivers" />
        </div>
        {snap.notes ? <Note kind="warn">{snap.notes}</Note> : null}
        <Panel title="Under 90 seconds" hint="Newest pre-trip under 90 seconds. Text sends to the driver's Cortex work phone (route drivers only).">
          <PeopleTable empty="None" rows={snap.under90} columns={['Driver', 'VIN (last 4)', 'Seconds', 'Route', 'Text']} render={(row) => (
            <>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.name}{row.sweeper ? ' (Sweeper)' : ''}</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.vin4 || '—'}</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-right font-extrabold text-[var(--br-bad)]">{row.seconds}s</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{routeLabel(row)}</td>
              {textCell(row, 'under90')}
            </>
          )} />
        </Panel>
        <Panel title="Duration unavailable" hint="Pre-trip found, but Cortex has no end time, so the length can't be read.">
          <PeopleTable empty="None" rows={snap.unavailable} columns={['Driver', 'VIN (last 4)', 'Started', 'Route', 'Text']} render={(row) => (
            <>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.name}{row.sweeper ? ' (Sweeper)' : ''}</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.vin4 || '—'}</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.startedLocal || '—'}</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{routeLabel(row)}</td>
              {textCell(row, 'unavailable')}
            </>
          )} />
        </Panel>
        <Panel title="Not yet inspected" hint="Route drivers with no pre-trip today.">
          <PeopleTable empty="None, every route driver has a pre-trip" rows={snap.notInspected} columns={['Driver', 'Route', 'Text']} render={(row) => (
            <>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.name}</td>
              <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.routeCode || '—'}</td>
              {textCell(row, 'notInspected')}
            </>
          )} />
        </Panel>
        <details className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
          <summary className="cursor-pointer text-base font-extrabold">Passed (90 seconds or longer): {snap.passed.length}</summary>
          <div className="mt-3">
            <PeopleTable empty="None yet" rows={snap.passed} columns={['Driver', 'VIN (last 4)', 'Seconds', 'Route']} render={(row) => (
              <>
                <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.name}{row.sweeper ? ' (Sweeper)' : ''}</td>
                <td className="border-b border-[var(--br-line)] px-2.5 py-2">{row.vin4 || '—'}</td>
                <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-right">{row.seconds}s</td>
                <td className="border-b border-[var(--br-line)] px-2.5 py-2">{routeLabel(row)}</td>
              </>
            )} />
          </div>
        </details>
        <p className="text-[12.5px] text-[var(--br-muted)]">
          {longDate(snap.date)} · {station} · {snap.trigger === 'manual' ? 'Refresh check' : 'automatic check'} at {snap.checkedLocal}. Automatic checks: {extra.auto}. After that, press Refresh.
        </p>
      </>
    )
  }

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'DVIC 90-Second Compliance' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">DVIC 90-Second Compliance · {station}</h2>
        <button type="button" className={btnPrimary} disabled={loading} title={pending ? 'A check is already requested' : 'Ask for a new check of Cortex Fleet, then read the result'} onClick={() => { void onRefresh() }}>↻ Refresh</button>
      </div>
      <p className="mb-3.5 max-w-3xl text-[var(--br-muted)]">
        Today's pre-trip inspections from Cortex Fleet, from midnight to the time of the check (newest pre-trip per driver and van; post-trips are not counted). A pre-trip passes at 90 seconds or longer. Checks run automatically at {extra.auto}; after that, press Refresh to ask for a new check (Lucy picks it up within about 5 minutes).
      </p>
      <div className={`mb-4 min-h-[18px] text-[13px] ${statusBad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{status}</div>
      {pending ? <Note kind="warn">New check requested at {new Intl.DateTimeFormat('en-US', { timeZone: cfg.tz, hour: 'numeric', minute: '2-digit' }).format(new Date(pending.ms))} {cfg.zone}{pending.state === 'running' ? ' and running now' : '. It is picked up within about 5 minutes'}. The result appears here when it finishes.</Note> : null}
      {body}
      {modal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/55 p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setModal(null) }}>
          <div className="w-full max-w-xl rounded-[14px] bg-white p-5 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="dvic-dialog-title">
            <h3 id="dvic-dialog-title" className="text-lg font-extrabold">Text {modal.row.name}</h3>
            <p className="mt-1 text-[13px] text-[var(--br-muted)]">Route {modal.row.routeCode}{modal.row.vin4 ? ` · VIN ending ${modal.row.vin4}` : ''}{modal.reason === 'under90' ? ` · ${modal.row.seconds} seconds` : ''}</p>
            <p className="mt-2 text-[13px] text-[var(--br-muted)]">Goes into the send queue. Lucy sends it from the BRDZ texting line (Google Messages for Web), usually within about 5 minutes, to the work phone Cortex lists for this route at that moment ("Contact" → "Current device"). Only drivers on today's list can be texted; at most 2 texts per driver per day, 30 minutes apart; a request not picked up within 20 minutes is not sent. Nothing is sent unless you press Send.</p>
            <label className="mt-3 block text-[13px] font-bold" htmlFor="dvic-message">Message (edit before sending)</label>
            <textarea id="dvic-message" className="mt-1 min-h-32 w-full rounded-lg border border-[var(--br-line)] p-2" maxLength={480} value={message} onChange={(event) => { setMessage(event.target.value); setModalErr('') }} />
            <div className="text-right text-xs text-[var(--br-muted)]">{message.length} / 480</div>
            <label className="mt-2 block text-[13px] font-bold" htmlFor="dvic-by">Your name</label>
            <input id="dvic-by" className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2.5 py-2" maxLength={60} placeholder="e.g. Orlando" value={by} onChange={(event) => { setBy(event.target.value); setModalErr('') }} />
            <div className="mt-2 min-h-[18px] text-[13px] font-bold text-[var(--br-bad)]" role="alert">{modalErr}</div>
            <div className="mt-3 flex flex-wrap justify-end gap-2.5">
              <button type="button" className={btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="button" className={btnPrimary} disabled={sending} onClick={() => { void sendText() }}>{sending ? 'Queuing…' : 'Send text'}</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

function PeopleTable({ rows, columns, empty, render }: { rows: DvicPerson[]; columns: string[]; empty: string; render: (row: DvicPerson) => ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm whitespace-nowrap">
        <thead>
          <tr>{columns.map((col) => <th key={col} className="border-b border-[var(--br-line)] bg-[#fafafa] px-2.5 py-2 text-left text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]">{col}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td className="border-b border-[var(--br-line)] px-2.5 py-2 italic text-[var(--br-muted)]" colSpan={columns.length}>{empty}</td></tr>
          ) : rows.map((row) => <tr key={`${row.name}-${row.routeCode}-${row.vin4}`}>{render(row)}</tr>)}
        </tbody>
      </table>
    </div>
  )
}
