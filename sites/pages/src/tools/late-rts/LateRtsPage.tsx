import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { STATIONS, type StationId } from '../../config/stations'
import { POLL_MS } from '../../config/timing'
import { useStation } from '../../context/StationContext'
import { btn, Crumbs, EmptyState, Note, StatCard } from '../../components/ui'
import { clock, hm, localMinutes, todayIn } from '../../lib/time'
import { usePolling } from '../../lib/usePolling'
import { loadLateRts, submitLateRefresh } from './api'
import { LateRtsMap } from './LateRtsMap'
import { isBehind, loadPace, type PaceLoad, type PaceRowX } from './pace'
import { BehindBadge, PaceDetails, TextStatus } from './PaceDetails'
import {
  CI_SRC,
  dotLegend,
  marginColor,
  marginTxt,
  plannedView,
  refreshBlock,
  RISK_LABEL,
  STALE_MIN,
  swapView,
  type LateLoad,
  type LrRoute,
  type LrSnap,
} from './logic'

const PACE_KEY = 'lrPrePaceAdjust'
const BY_KEY = 'lrBy'

function readPace(): boolean {
  try { return localStorage.getItem(PACE_KEY) !== 'off' } catch { return true }
}

export function LateRtsPage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('')
  const [statusBad, setStatusBad] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState<LateLoad | null>(null)
  const [mode, setMode] = useState<'pre' | 'live'>('pre')
  const picked = useRef(false)
  const [paceOn, setPaceOn] = useState(readPace)
  const [swapOn, setSwapOn] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [pace, setPace] = useState<PaceLoad | null>(null)
  const [paceOpen, setPaceOpen] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [myAsk, setMyAsk] = useState<{ id: string; station: StationId; at: number; pulledBefore: number } | null>(null)
  const dataRef = useRef<LateLoad | null>(null)
  const ask = myAsk && myAsk.station === station ? myAsk : null
  const refresh = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    picked.current = false
    setSelected(null)
    setPaceOpen(null)
    setPace(null)
    dataRef.current = null
    setData(null)
  }, [station])

  useEffect(() => {
    let live = true
    loadPace(station, todayIn(cfg.tz))
      .then((next) => { if (live) setPace(next) })
      .catch(() => { if (live) setPace((old) => old ?? { data: null, texts: [], textsOk: false, error: 'could not read the pace data' }) })
    return () => { live = false }
  }, [station, tick, cfg.tz])

  useEffect(() => {
    let live = true
    setLoading(true)
    loadLateRts(station)
      .then((next) => {
        if (!live) return
        dataRef.current = next
        setData(next)
        setError('')
        if (!picked.current) setMode(next.live && next.live.status === 'ok' ? 'live' : 'pre')
        setStatus('')
        setStatusBad(false)
      })
      .catch(() => {
        if (!live) return
        setStatus('Could not reach the Late RTS data. Showing the last numbers loaded.')
        setStatusBad(true)
        if (!dataRef.current) setError('Could not load Late RTS data.')
      })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [station, tick])

  usePolling(refresh, POLL_MS.lateRts, !loading)

  const base = data ? data[mode] : null
  const paceOff = mode === 'pre' && !paceOn
  let view: LrSnap | null = base && base.status !== 'failed' && base.routes ? (paceOff ? plannedView(base) : base) : base
  const canSwap = mode === 'pre' && !!base && base.status !== 'failed' && !!base.recs?.paceSwaps && !paceOff
  if (canSwap && swapOn && view) view = swapView(view)

  const notes = view ? buildNotes(view, mode, paceOff, station, data, ask) : []

  // Pace Check rows for routes still on the road (the map's "done" routes are never texted)
  const paceView = mode === 'live' && view && view.status !== 'failed' ? view : null
  const paceBy = useMemo(() => {
    const m = new Map<string, PaceRowX>()
    if (!paceView || !pace?.data) return m
    const open = new Set(paceView.routes.filter((r) => r.risk !== 'done').map((r) => r.code))
    for (const r of pace.data.rows) if (open.has(r.code) && isBehind(r)) m.set(r.code, r)
    return m
  }, [paceView, pace])
  let paceBlock = ''
  if (paceView && pace?.data) {
    const a = Date.parse(pace.data.pulledAt || '')
    const b = paceView.pulledAt ? +new Date(paceView.pulledAt) : NaN
    if (!(Math.abs(a - b) <= 2 * 60000)) paceBlock = `The pace check is from ${clock(a, cfg.tz)} but the map is from ${clock(b, cfg.tz)} ${cfg.zone}. Sending waits until both come from the same update.`
  }
  if (paceView && pace && !pace.textsOk && !paceBlock) paceBlock = 'The text log could not be read, so the 2-hour limit cannot be checked. Try again in a minute.'
  if (paceView && pace) {
    if (pace.error) notes.push({ text: `Pace check: ${pace.error}.`, kind: 'warn' })
    else if (!pace.data) notes.push({ text: 'No pace check for today yet. It is built right after each on-the-road update.', kind: 'info' })
    else if (paceBy.size) notes.push({ text: `${paceBy.size} driver${paceBy.size === 1 ? ' is' : 's are'} on pace to finish more than 60 min past their 10-hour mark. Press Details in the Pace check column to see why and text them.`, kind: 'pace' })
    if (paceBlock && paceBy.size) notes.push({ text: paceBlock, kind: 'warn' })
  }

  async function onRefreshClick() {
    if (!data || refreshing) return
    const pulled = data.live?.pulledAt ? +new Date(data.live.pulledAt) : 0
    const now = Date.now()
    const block = refreshBlock(station, now, pulled, data.refresh, localMinutes(now, cfg.tz), cfg.tz)
    if (block) { setStatus(block); setStatusBad(true); return }
    setRefreshing(true)
    setStatus('Sending Refresh request…')
    setStatusBad(false)
    const at = Date.now()
    let by = ''
    try { by = localStorage.getItem(BY_KEY) || '' } catch { /* ignore */ }
    try {
      const id = await submitLateRefresh(station, by, at)
      setMyAsk({ id, station, at, pulledBefore: pulled })
      setStatus(`Refresh requested at ${clock(at, cfg.tz)} ${cfg.zone}.`)
      setTick((n) => n + 1)
    } catch {
      setStatus('Could not send the Refresh request. Showing the latest saved numbers.')
      setStatusBad(true)
    } finally {
      setTimeout(() => setRefreshing(false), 60_000)
    }
  }

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'Late RTS Risk' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Late RTS Risk · {station}</h2>
        <div className="text-right text-sm font-bold">{mode === 'live' ? `Updates every 30 minutes${view?.pulledAt ? ` · last updated ${clock(view.pulledAt, cfg.tz)} ${cfg.zone}` : ''}` : ''}</div>
        {mode === 'live' ? <button type="button" className={btn} disabled={refreshing} title="Ask Lucy for a new Cortex pull for this station now. Not available within 10 minutes of the last pull." onClick={() => { void onRefreshClick() }}>Refresh</button> : null}
      </div>
      <p className="mb-3 max-w-4xl text-[var(--br-muted)]">Projected clock-out for every route against the 10-hour limit, using Amazon's plan and each driver's pace. Suggestions only. Dispatch decides.</p>
      <p className="mb-3 border-l-4 border-[var(--br-red)] bg-[#f9fafb] px-3 py-2 text-sm"><b>How projections work:</b> before 3:00 PM station time they are based on each driver's historical performance (scorecard). From 3:00 PM on they are based on today's actual pace, falling back to history for a route with no pace yet.</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full border border-[var(--br-line)] bg-white p-1" role="group" aria-label="View">
          {(['pre', 'live'] as const).map((item) => (
            <button key={item} type="button" className={`cursor-pointer rounded-full border-0 px-4 py-1.5 font-bold ${mode === item ? 'bg-[var(--br-red)] text-white' : 'bg-transparent'}`} aria-pressed={mode === item} onClick={() => { picked.current = true; setMode(item) }}>{item === 'pre' ? 'Pre-loadout' : 'On the road'}</button>
          ))}
        </div>
        {mode === 'pre' && base && base.status !== 'failed' ? (
          <Switch checked={paceOn} label="Adjust for driver pace (scorecard)" title="On: the projection includes each driver's scorecard pace. Off: planned route time only (clock-in + routed + 15 min pre-trip + 30 min break + 15 min RTS)." onChange={(on) => { setPaceOn(on); try { localStorage.setItem(PACE_KEY, on ? 'on' : 'off') } catch { /* ignore */ } }} />
        ) : null}
        {canSwap ? <Switch checked={swapOn} label="Show recommended swaps" title="Recolors the map as if the recommended swaps were made. Nursery and On-Road Experience routes never move. Pre-loadout only." onChange={setSwapOn} /> : null}
      </div>
      <div className={`mb-3 min-h-[18px] text-[13px] ${statusBad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{status}</div>
      {view && view.status !== 'failed' ? notes.map((note) => <Note key={note.text} kind={note.kind}>{note.text}</Note>) : null}
      {loading && !data && !error ? <EmptyState title="Loading Late RTS…" /> : null}
      {error && !data ? <EmptyState title={error} detail="It tries again by itself every minute while the page is open." bad /> : null}
      {!view ? (
        mode === 'pre'
          ? <EmptyState title="No pre-loadout map yet today." detail={`It is built from Cortex from 8:35 AM ${cfg.zone} and is normally ready by 8:45.`} />
          : <EmptyState title="No on-the-road data yet today." detail="On-road updates start once routes are delivering and then every 30 minutes until 10:30 PM ET (DII5) or 11:00 PM CT (DII4). Dispatch can press Refresh for an extra pull." />
      ) : view.status === 'failed' ? (
        <EmptyState title={`The ${clock(view.pulledAt, cfg.tz)} ${cfg.zone} pull from Cortex failed.`} detail={`${view.reason ? `${view.reason}. ` : ''}The next scheduled update will try again, or press Refresh.`} bad />
      ) : (
        <LateBody snap={view} mode={mode} station={station} tz={cfg.tz} zone={cfg.zone} selected={selected} onSelect={setSelected}
          pace={{ by: paceBy, texts: pace?.texts ?? [], asOfTxt: pace?.data?.asOfTxt, block: paceBlock, open: paceOpen, setOpen: setPaceOpen, onSent: refresh }} />
      )}
    </>
  )
}

function buildNotes(view: LrSnap, mode: string, paceOff: boolean, station: StationId, data: LateLoad | null, ask: { id: string; station: StationId; at: number; pulledBefore: number } | null) {
  const cfg = STATIONS[station]
  const notes: { text: string; kind: 'info' | 'warn' | 'bad' | 'ok' | 'pace' }[] = []
  if (view.sources?.standupNote) notes.push({ text: view.sources.standupNote, kind: 'warn' })
  for (const text of view.sources?.sheetNotes ?? []) {
    if (/^clock-in matched/i.test(text)) continue
    notes.push({ text: text.replace(/unmatched drivers use Amazon.s plan\.?$/, "unmatched drivers use Amazon's plan, with clock-in set to 15 minutes before departure."), kind: 'warn' })
  }
  if (view.lastFailure) notes.push({ text: `The latest pull at ${clock(view.lastFailure.at, cfg.tz)} ${cfg.zone} failed (${view.lastFailure.reason}). Showing the ${clock(view.pulledAt, cfg.tz)} data.`, kind: 'bad' })
  const pulled = view.pulledAt ? +new Date(view.pulledAt) : 0
  if (mode === 'live' && pulled && (Date.now() - pulled) / 60000 > STALE_MIN) notes.push({ text: `This on-road data is ${Math.round((Date.now() - pulled) / 60000)} minutes old.`, kind: 'warn' })
  if (paceOff) notes.push({ text: 'Showing planned route time (no driver-pace adjustment): clock-in + routed time + 15 min pre-trip + 30 min break + 15 min RTS.', kind: 'pace' })
  if (view.missingDetails?.length) notes.push({ text: `Stop details missing for ${view.missingDetails.join(', ')}. Those routes use the pre-loadout projection.`, kind: 'warn' })
  if (mode === 'live' && data) {
    const mine = ask && ask.station === station ? data.requests.find((x) => x.id === ask.id) : undefined
    if (ask && ask.station === station && pulled > ask.pulledBefore && pulled >= ask.at - 60000) notes.push({ text: `New snapshot: captured ${clock(pulled, cfg.tz)} ${cfg.zone}.`, kind: 'ok' })
    else if (mine && (mine.status === 'rejected' || mine.status === 'failed' || mine.status === 'expired')) notes.push({ text: `Refresh ${mine.status}${mine.detail ? `: ${mine.detail}` : ''}.`, kind: 'warn' })
    else if (data.refresh) notes.push({ text: `Refresh requested at ${clock(data.refresh.requestedAtMs, cfg.tz)} ${cfg.zone}${data.refresh.status === 'running' ? ', pulling Cortex now' : ''}. The new snapshot time shows here when it is ready (usually 5 to 15 minutes).`, kind: 'info' })
  }
  return notes
}

interface PaceProps { by: Map<string, PaceRowX>; texts: PaceLoad['texts']; asOfTxt?: string; block: string; open: string | null; setOpen: (code: string | null) => void; onSent: () => void }

function LateBody({ snap, mode, station, tz, zone, selected, onSelect, pace }: {
  pace: PaceProps
  snap: LrSnap
  mode: 'pre' | 'live'
  station: StationId
  tz: string
  zone: string
  selected: string | null
  onSelect: (code: string | null) => void
}) {
  const sm = snap.summary
  const live = mode === 'live'
  const order: Record<string, number> = { high: 0, watch: 1, ok: 2, done: 3, none: 4 }
  const rows = snap.routes.filter((o) => !o.addon).slice().sort((a, b) => (order[a.risk] ?? 9) - (order[b.risk] ?? 9) || ((a.margin ?? 1e9) - (b.margin ?? 1e9)))
  const chosen = snap.routes.find((r) => r.code === selected) ?? null
  const areas = snap.recs.areas ?? []
  const rescues = snap.recs.rescues ?? []
  const swaps = snap.recs.swaps ?? []
  const openPace = (code: string) => {
    pace.setOpen(code)
    setTimeout(() => document.querySelector(`tr[data-pace="${code}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  const cols = live ? 9 : 8
  return (
    <>
      <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        <StatCard k="CX routes" v={sm.cxRoutes} s={sm.addons ? `+${sm.addons} AmFlex (not scored) · TX left out` : 'TX left out'} />
        {live
          ? <StatCard k="Pace vs plan" v={sm.avgPace == null ? '—' : sm.avgPace > 1 ? `${Math.round((sm.avgPace - 1) * 100)}% slower` : sm.avgPace < 1 ? `${Math.round((1 - sm.avgPace) * 100)}% faster` : 'On plan'} s={`${sm.paceRoutes ?? 0} routes with enough stops`} />
          : <StatCard k="Avg route length" v={hm(sm.avgRoutedMin)} s="Amazon routed minutes" />}
        <StatCard k="High risk" v={sm.high} s="Projected past 10 hours" tone="hi" />
        <StatCard k="Watch" v={sm.watch} s="Within 20 min of the 10-hour limit" tone="wa" />
      </div>
      <div className="mb-3.5 flex flex-col gap-3.5 lg:h-[clamp(460px,calc(100vh-150px),920px)] lg:flex-row lg:flex-nowrap">
        <div className="relative min-w-0 flex-[999] lg:flex lg:flex-col">
          <LateRtsMap snap={snap} mode={mode} station={station} selected={selected} onSelect={onSelect} />
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[500] w-[230px] max-w-[calc(100%-20px)] rounded-lg bg-white/95 p-2.5 text-xs shadow">
            <b>{live ? 'On the road · ' : 'Pre-loadout · '}projected clock-out vs 10-hour limit</b>
            <div className="lr-grad" />
            <div className="flex justify-between text-[#3e434e]"><span>90+ min spare</span><span>At limit · then yellow</span><span>30 over yellow · 60 red · 90+ black</span></div>
            <div className="mt-1 text-[var(--br-muted)]">{dotLegend(snap, mode)} N = nursery. Gray = AmFlex. Circles = areas with little help nearby.</div>
          </div>
        </div>
        <div className={`flex min-w-0 flex-1 basis-80 flex-col gap-3 lg:h-full lg:overflow-y-auto ${selected ? 'lg:[&>*:last-child]:order-first' : ''}`}>
          {selected ? <Detail route={chosen} tz={tz} paceRow={live && chosen ? pace.by.get(chosen.code) : undefined} onPace={openPace} /> : null}
          <section className="rounded-xl border border-[var(--br-line)] bg-white p-3.5">
            <h3 className="mb-2 text-[15px] font-extrabold">Possible sweeper areas</h3>
            {areas.length === 0 ? <p className="text-[13px] text-[var(--br-muted)]">No area looks like it needs a sweeper right now: every at-risk route has shorter routes close by.</p> : null}
            {areas.map((area) => <Rec key={area.n} n={area.n} color={area.helperCount <= 1 ? '#C8102E' : '#D97706'} title={area.area} sub={`${area.routes.join(', ')}. ${area.why} About ${area.minutesNeeded} min of help needed.`} />)}
            {areas.length ? <p className="mt-2 text-[13px] text-[var(--br-muted)]">Dispatch decides how many sweepers to send.</p> : null}
            {mode === 'pre' ? (
              <>
                <h3 className="mt-3 mb-2 text-[15px] font-extrabold">Driver swaps to consider</h3>
                {snap.swapMoves ? <p className="mb-2 text-[13px] text-[var(--br-muted)]">With these moves: late routes {snap.swapTotals?.lateBefore} → {snap.swapTotals?.lateAfter}, minutes over the limit {snap.swapTotals?.overMinBefore} → {snap.swapTotals?.overMinAfter} (scorecard projection). Nursery and On-Road Experience routes stay put: {snap.swapTotals?.locked?.join(', ') || 'none'}.</p> : null}
                {snap.swapMoves?.map((move, i) => <Rec key={`${move.from}-${move.to}`} n={i + 1} color="#374151" title={`${move.driver}: ${move.from} → ${move.to}`} sub={`Margin ${move.marginBefore} → ${move.marginAfter} min`} />)}
                {swaps.length === 0 ? <p className="text-[13px] text-[var(--br-muted)]">No same-wave swap clearly helps.</p> : null}
                {swaps.map((swap, i) => <Rec key={swap.text} n={i + 1} color="#374151" title={swap.text} sub={`${swap.why} ${swap.driverNotes.join(' · ')}`} />)}
                <p className="mt-2 text-[13px] text-[var(--br-muted)]">Swaps only pair routes in the same wave with the same block length and van type. Make any change in Cortex yourself.</p>
                {snap.covered?.length ? <p className="mt-2 text-[13px] text-[var(--br-muted)]">Not circled: {snap.covered.map((c) => `${c.area} (${c.routes.join(', ')}, ${c.helperCount} shorter routes nearby)`).join('; ')}.</p> : null}
              </>
            ) : (
              <>
                <h3 className="mt-3 mb-2 text-[15px] font-extrabold">Rescue ideas{rescues.length > 10 ? ` (worst 10 of ${rescues.length})` : ''}</h3>
                {rescues.length === 0 ? <p className="text-[13px] text-[var(--br-muted)]">No route is projected past 10 hours right now.</p> : null}
                {rescues.slice(0, 10).map((r, i) => <Rec key={r.route} n={i + 1} color={r.helper ? '#D97706' : '#C8102E'} title={`${r.route} (${r.driver || 'no driver'}), ${r.shortMin} min over · ${r.area}`} sub={r.text} />)}
              </>
            )}
          </section>
          {live ? (
            <section className="rounded-xl border border-[var(--br-line)] bg-white p-3.5">
              <h3 className="mb-2 text-[15px] font-extrabold">Problems coming up</h3>
              {snap.alerts?.length ? null : <p className="text-[13px] text-[var(--br-muted)]">Nothing flagged.</p>}
              {(snap.alerts ?? []).map((alert) => (
                <button key={alert.route} type="button" className="flex w-full cursor-pointer gap-2 border-0 border-t border-[var(--br-line)] bg-transparent py-2 text-left" onClick={() => onSelect(alert.route)}>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${chip(alert.risk)}`}>{RISK_LABEL[alert.risk] ?? alert.risk}</span>
                  <span><b>{alert.route} · {alert.driver || '—'}</b><span className="block text-[13px] text-[var(--br-muted)]">{alert.reasons.join(' · ')}</span></span>
                </button>
              ))}
            </section>
          ) : null}
          {!selected ? <Detail route={null} tz={tz} onPace={openPace} /> : null}
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--br-line)] bg-white">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {(live ? ['Route', 'Driver', 'Risk', 'Stops', 'Pace', 'Proj. clock-out', '10-hr limit', 'Margin', 'Pace check'] : ['Route', 'Driver', 'Risk', 'Length', 'Clock-in', 'Proj. clock-out', 'Margin', 'Scorecard']).map((h) => (
                <th key={h} className="whitespace-nowrap border-b border-[var(--br-line)] bg-[#fafafb] px-3 py-2.5 text-left text-xs font-bold text-[var(--br-muted)]">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const pr = live ? pace.by.get(row.code) : undefined
              return (
              <Fragment key={row.code}>
              <tr data-code={row.code} className={`cursor-pointer hover:bg-[#fafafb] ${selected === row.code ? 'bg-[#fff5f6]' : ''}`} onClick={() => onSelect(row.code)}>
                <td className="border-b border-[#f0f1f3] px-3 py-2"><span className="mr-1.5 inline-block size-[11px] rounded-full border border-white shadow" style={{ background: row.risk === 'done' ? '#9CA3AF' : marginColor(row.margin) }} /><b>{row.code}{row.nurseryLevel ? ' N' : ''}</b></td>
                <td className="border-b border-[#f0f1f3] px-3 py-2">{row.driver || '(unassigned)'}</td>
                <td className="border-b border-[#f0f1f3] px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${chip(row.risk)}`}>{RISK_LABEL[row.risk] ?? row.risk}</span></td>
                {live ? (
                  <>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{row.live ? `${row.live.done} / ${row.live.total}` : '—'}</td>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{row.live && row.live.ratio != null ? (row.live.todayRatio == null ? `history ×${row.live.ratio.toFixed(2)}` : `×${row.live.todayRatio.toFixed(2)}`) : '—'}</td>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{clock(row.projOut, tz)}</td>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{clock(row.limit, tz)}</td>
                  </>
                ) : (
                  <>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{hm(row.routedMin)}{row.blockHrs ? ` · ${row.blockHrs}h` : ''}</td>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{clock(row.clockIn, tz)}{row.clockInSrc !== 'standup' ? ' *' : ''}</td>
                    <td className="border-b border-[#f0f1f3] px-3 py-2">{clock(row.projOut, tz)}</td>
                  </>
                )}
                <td className="border-b border-[#f0f1f3] px-3 py-2">{marginTxt(row.margin)}</td>
                {!live ? <td className="border-b border-[#f0f1f3] px-3 py-2">{row.hist ? `${row.hist.status || ''}${row.hist.eff != null ? ` ${row.hist.eff >= 0 ? '+' : ''}${row.hist.eff}` : ''}` : 'no history'}</td> : null}
                {live ? (
                  <td className="whitespace-nowrap border-b border-[#f0f1f3] px-3 py-2">
                    {pr ? (
                      <span className="inline-flex items-center gap-2">
                        <BehindBadge row={pr} />
                        <button type="button" className="cursor-pointer border-0 bg-transparent font-extrabold text-[var(--br-red)]" aria-expanded={pace.open === row.code} onClick={(e) => { e.stopPropagation(); pace.setOpen(pace.open === row.code ? null : row.code) }}>{pace.open === row.code ? 'Hide' : 'Details'}</button>
                      </span>
                    ) : null}
                    {pr ? <div><TextStatus station={station} row={pr} texts={pace.texts} tz={tz} zone={zone} /></div> : null}
                  </td>
                ) : null}
              </tr>
              {pr && pace.open === row.code ? (
                <tr data-pace={row.code}><td colSpan={cols} className="border-b border-[var(--br-line)] bg-[#fafafa] px-3 py-3">
                  <PaceDetails key={`${row.code}-${pr.done}`} station={station} row={pr} texts={pace.texts} tz={tz} zone={zone} asOfTxt={pace.asOfTxt} sendBlock={pace.block} onSent={pace.onSent} />
                </td></tr>
              ) : null}
              </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-[var(--br-muted)]">
        {station} · {snap.date} · pulled from Cortex {clock(snap.pulledAt, tz)} {zone} · clock-in: {snap.sources?.clockIn?.standup ?? 0} from stand-up times, {(snap.sources?.clockIn?.amazonNoSheet ?? 0) + (snap.sources?.clockIn?.amazonNoMatch ?? 0) + (snap.sources?.clockIn?.amazonBadStandup ?? 0)} from Amazon's plan · driver history: {snap.sources?.history ?? '—'} ({snap.sources?.historyMatched ?? 0} matched).
      </p>
    </>
  )
}

function Detail({ route, tz, paceRow, onPace }: { route: LrRoute | null; tz: string; paceRow?: PaceRowX; onPace: (code: string) => void }) {
  if (!route) return <section className="rounded-xl border border-[var(--br-line)] bg-white p-3.5 text-[13px] text-[var(--br-muted)]">Click a route on the map or in the list to see its details.</section>
  const facts: [string, string][] = [
    ['Clock-in', `${clock(route.clockIn, tz)} (${CI_SRC[route.clockInSrc ?? ''] ?? route.clockInSrc ?? ''}${route.clockInMatch && route.clockInMatch !== 'name' ? `, matched by ${route.clockInMatch}` : ''}${route.sheetStandup ? `; sheet says ${route.sheetStandup}` : ''})`],
    ['10-hour limit', clock(route.limit, tz)],
    ['Projected clock-out', clock(route.projOut, tz)],
    ['Margin', marginTxt(route.margin)],
    ['Routed', hm(route.routedMin)],
    ['Scorecard', route.hist ? `${route.hist.status || '—'}, ${route.hist.eff == null ? '—' : `${route.hist.eff >= 0 ? '+' : ''}${route.hist.eff} min vs plan`}, ${route.hist.routeDays ?? 0} days` : 'no history'],
  ]
  if (route.live) {
    facts.push(['Stops', `${route.live.done} / ${route.live.total}`])
    facts.push(['Last stop', `${clock(route.live.lastAt, tz)}${route.live.behindMin != null ? ` (${route.live.behindMin >= 0 ? `${route.live.behindMin} min behind` : `${-route.live.behindMin} min ahead`})` : ''}`])
  }
  return (
    <section className="rounded-xl border border-[var(--br-line)] bg-white p-3.5">
      <div className="text-[22px] font-extrabold">{route.code}</div>
      <div className="text-[13px] text-[var(--br-muted)]">{route.driver || '(unassigned)'} · {route.addon ? 'AmFlex add-on' : `${route.nurseryLevel ? `nursery L${route.nurseryLevel} · ` : ''}${route.blockHrs ? `${route.blockHrs}-hour block` : 'block unknown'}`}</div>
      <div className="my-2.5 grid grid-cols-2 gap-2">
        {facts.map(([k, v]) => <div key={k} className="rounded-lg bg-[#f6f7f9] px-2.5 py-2"><div className="text-[11px] font-bold text-[var(--br-muted)]">{k}</div><div className="font-extrabold">{v}</div></div>)}
      </div>
      {route.reasons.length ? <div>{route.reasons.join(' · ')}</div> : null}
      {paceRow ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--br-line)] pt-2.5">
          <BehindBadge row={paceRow} />
          <button type="button" className={btn} onClick={() => onPace(route.code)}>Pace details & text</button>
        </div>
      ) : null}
    </section>
  )
}

function Rec({ n, color, title, sub }: { n: number; color: string; title: string; sub: string }) {
  return (
    <div className="flex gap-2.5 border-t border-[var(--br-line)] py-2 text-sm first:border-t-0">
      <div className="flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold text-white" style={{ background: color }}>{n}</div>
      <div><div className="font-bold">{title}</div>{sub ? <div className="text-[13px] text-[var(--br-muted)]">{sub}</div> : null}</div>
    </div>
  )
}

function Switch({ checked, label, title, onChange }: { checked: boolean; label: string; title: string; onChange: (on: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold" title={title}>
      <input className="peer sr-only" type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="relative h-[22px] w-10 rounded-full bg-[#9CA3AF] peer-checked:bg-[var(--br-red)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#2563EB] after:absolute after:top-[3px] after:left-[3px] after:size-4 after:rounded-full after:bg-white after:transition-all peer-checked:after:left-[21px]" />
      {label}
    </label>
  )
}

function chip(risk: string): string {
  if (risk === 'high') return 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]'
  if (risk === 'watch') return 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]'
  if (risk === 'ok') return 'bg-[var(--br-good-bg)] text-[var(--br-good)]'
  return 'bg-[#e8eaee] text-[#3e434e]'
}
