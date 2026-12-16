import { useCallback, useEffect, useState } from 'react'
import { STATIONS, type StationId } from '../../config/stations'
import { POLL_MS } from '../../config/timing'
import { useStation } from '../../context/StationContext'
import { btn, Crumbs, EmptyState, StatCard } from '../../components/ui'
import { noRouteDay } from '../../lib/holidays'
import { dayLabel, nowClock, seenIn, timeIn, todayIn } from '../../lib/time'
import { usePolling } from '../../lib/usePolling'
import { loadEdvSnapshot } from './api'
import { EdvMap } from './EdvMap'
import type { EdvSnapshot, EdvVan } from './logic'

const READY: Record<StationId, string> = {
  DII5: 'about 9:00 AM ET',
  DII4: 'shortly after 8:40 AM CT',
}

export function EdvPage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('')
  const [statusBad, setStatusBad] = useState(false)
  const [empty, setEmpty] = useState<{ title: string; detail: string } | null>(null)
  const [snap, setSnap] = useState<EdvSnapshot | null>(null)
  const refresh = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    let live = true
    const day = todayIn(cfg.tz)
    const holiday = noRouteDay(day)
    setLoading(true)
    setSnap(null)
    if (holiday) {
      setEmpty({ title: `No routes today (${holiday}).`, detail: 'The EDV map is not built on no-route days.' })
      setStatus(`Checked ${nowClock(cfg.tz)} ${cfg.zone}`)
      setStatusBad(false)
      setLoading(false)
      return () => { live = false }
    }
    loadEdvSnapshot(station, day)
      .then((next) => {
        if (!live) return
        setStatus(`Checked ${nowClock(cfg.tz)} ${cfg.zone}`)
        setStatusBad(false)
        if (!next || next.status !== 'ok' || next.date !== day || next.station !== station) {
          setSnap(null)
          setEmpty({ title: 'No EDV map yet for today.', detail: `It is built each morning once Amazon posts the miles file (${station}: ready ${READY[station]}). If it is missing by then, Clifford is notified.` })
          return
        }
        setEmpty(null)
        setSnap(next)
      })
      .catch(() => {
        if (!live) return
        setSnap(null)
        setEmpty({ title: 'Could not read the EDV map data.', detail: 'Press Refresh to try again.' })
        setStatus('Could not read the EDV map data. Press Refresh to try again.')
        setStatusBad(true)
      })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [station, cfg.tz, cfg.zone, tick])

  usePolling(refresh, POLL_MS.edv, !loading)

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'EDV Mileage Map' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">EDV Mileage Map · {station}</h2>
        <button type="button" className={btn} disabled={loading} onClick={refresh}>{loading ? 'Refreshing…' : '↻ Refresh'}</button>
      </div>
      <p className="mb-3.5 max-w-3xl text-[var(--br-muted)]">Start-of-day planning report for today's electric (Rivian) routes. Built each morning from Amazon's miles file, Cortex route centers and Rivian FleetOS charge readings. Times are {cfg.zone}.</p>
      <div className={`mb-3 min-h-[18px] text-[13px] ${statusBad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{status}</div>
      {loading && !snap && !empty ? <EmptyState title="Loading today's EDV map…" /> : null}
      {empty ? <EmptyState title={empty.title} detail={empty.detail} bad={statusBad} /> : null}
      {snap ? <EdvBody snap={snap} zone={cfg.zone} tz={cfg.tz} /> : null}
    </>
  )
}

function EdvBody({ snap, zone, tz }: { snap: EdvSnapshot; zone: string; tz: string }) {
  const stats = snap.stats
  const charge = snap.charge
  const longRoutes = snap.longRoutes ?? []
  const mismatches = snap.mismatches ?? {}
  const parts: string[] = []
  if (mismatches.fileOnly?.length) parts.push(`in the miles file but not in Cortex: ${mismatches.fileOnly.join(', ')}`)
  if (mismatches.cortexOnly?.length) parts.push(`in Cortex but not in the miles file: ${mismatches.cortexOnly.join(', ')}`)
  const foot = `Today only · Miles: ${snap.miles?.file ?? ''}${snap.miles?.postedAt ? ` (posted ${timeIn(snap.miles.postedAt, tz)} ${zone})` : ''} · Route centers: Cortex${snap.cortexReadAt ? ` ${timeIn(snap.cortexReadAt, tz)} ${zone}` : ''} · Built ${timeIn(snap.builtAt, tz)} ${zone}${(snap.revision ?? 0) > 1 ? ` · Update ${snap.revision} (Amazon posted a revised file)` : ''}`
  return (
    <>
      {snap.example ? <div className="mb-3 rounded-lg bg-[var(--br-warn-bg)] px-3 py-2 text-sm font-bold text-[var(--br-warn)]">EXAMPLE DATA — test sample only, not real routes or vans.</div> : null}
      <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
        <StatCard k="EDV routes" v={String(stats.n)} s={dayLabel(snap.date)} tone="hot" />
        <StatCard k="Planned miles" v={`${stats.lo}–${stats.hi}`} s="lowest – highest" />
        <StatCard k="Average" v={`${stats.avg} mi`} s="per EDV route" />
        {charge?.status === 'ok' ? <StatCard k="Charged" v={String(charge.charged ?? '')} s="fine for any route today" /> : null}
        {charge?.status === 'ok' ? <StatCard k="Need charge" v={String((charge.uncharged ?? 0) + (charge.partly ?? 0))} s={`${charge.uncharged ?? 0} charge first · ${charge.partly ?? 0} limited`} /> : null}
      </div>
      <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <h3 className="mb-1 text-base font-extrabold">{snap.station} BRDZ · {dayLabel(snap.date)} · EDV routes by planned miles</h3>
        <p className="mb-3 text-[13px] text-[var(--br-muted)]">Labels sit at each route's center. Blue = fewest planned miles, red = most. Lines point to the true spot where a label was moved to stay readable.</p>
        <EdvMap snap={snap} />
        <p className="mt-3 text-sm">{longRoutes.length ? `Routes of 100+ planned miles (${longRoutes.length}): ${longRoutes.map((r) => `${r.code} ${r.miles} mi`).join(', ')}` : 'No routes of 100 planned miles or more today.'}</p>
        {parts.length ? <p className="mt-2 text-sm">Left off the map ({parts.join('; ')}).</p> : null}
      </section>
      <ChargePanel snap={snap} zone={zone} tz={tz} />
      <p className="text-xs text-[var(--br-muted)]">{foot}</p>
    </>
  )
}

function ChargePanel({ snap, zone, tz }: { snap: EdvSnapshot; zone: string; tz: string }) {
  const charge = snap.charge ?? { status: 'missing' }
  const stats = snap.stats
  if (charge.status !== 'ok') {
    return <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4"><h3 className="mb-2 text-base font-extrabold">EDV charge check</h3><p className="font-bold text-[var(--br-bad)]">EDV charge check unavailable: {charge.reason || 'Rivian FleetOS could not be read'}.</p></section>
  }
  const vans = charge.vans ?? []
  const counts = charge.counts ?? { ok: 0, red: 0, noreading: 0 }
  const groups: [string, string][] = [
    ['red', 'Uncharged · Charge first'],
    ['orange', `Short routes only (avg route today ${stats.avg} mi)`],
    ['yellow', `Keep off the longest routes (longest today ${stats.hi} mi)`],
    ['noreading', 'No reading'],
    ['ok', 'Charged · fine for any route today'],
  ]
  const rec = snap.recommend
  const signout = vans.filter((v) => v.matchedBy === 'signout').length
  return (
    <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <h3 className="text-base font-extrabold">EDV charge check</h3>
      <p className="mb-3 text-[13px] text-[var(--br-muted)]">Rivian FleetOS {timeIn(charge.readAt, tz)} {zone} · margin = route +10% +15 mi left at return · safe miles = (Distance to Empty − 15) ÷ 1.1</p>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['ok', counts.ok, 'Charged · fine for any route'],
          ['part', charge.partly ?? 0, 'Partly charged · limits'],
          ['red', counts.red, 'Uncharged · charge first'],
          ['none', counts.noreading, 'No reading'],
        ].map(([tone, n, label]) => (
          <div key={String(tone)} className={`rounded-lg px-3 py-2 ${tone === 'ok' ? 'bg-[var(--br-good-bg)] text-[var(--br-good)]' : tone === 'red' ? 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]' : tone === 'part' ? 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]' : 'bg-[#f3f4f6] text-[#374151]'}`}>
            <div className="text-2xl font-extrabold">{n}</div>
            <div className="text-xs">{label}</div>
          </div>
        ))}
      </div>
      {charge.maintenance ? <p className="mb-3 text-sm"><span className="mr-1 inline-block size-2 rounded-full bg-[var(--br-bad)]" aria-label="In maintenance" />A red dot on a van name means that van is in maintenance. Maintenance vans stay in these counts and are not suggested for long routes.</p> : null}
      {rec?.status === 'ok' && rec.picks && rec.picks.length ? (
        <>
          <h3 className="mt-2 text-base font-extrabold">Recommended vans for routes of 100+ planned miles</h3>
          <p className="mb-2 text-[13px] text-[var(--br-muted)]">Best range goes to the longest of these routes; each van is suggested once. Vans in maintenance are not suggested. A suggestion only, assign in Cortex as usual.</p>
          {rec.uncovered ? <p className="mb-2 font-bold text-[var(--br-bad)]">{rec.uncovered} of {rec.long} routes of 100+ mi have no charged van with enough range.</p> : null}
          <div className="mb-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm whitespace-nowrap">
              <thead><tr>{['Route', 'Planned mi', 'Suggested van', 'VIN last 4', 'Safe range', 'Spare'].map((h, i) => <th key={h} className={`border-b border-[var(--br-line)] bg-[#fafafa] px-2.5 py-2 text-xs font-bold uppercase tracking-wide text-[var(--br-muted)] ${i === 1 || i >= 4 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
              <tbody>
                {rec.picks.map((pick) => (
                  <tr key={pick.code}>
                    <td className="border-b border-[var(--br-line)] px-2.5 py-2">{pick.code}</td>
                    <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-right">{Math.round(pick.miles)}</td>
                    {pick.van ? (
                      <>
                        <td className="border-b border-[var(--br-line)] px-2.5 py-2">{pick.van.name}</td>
                        <td className="border-b border-[var(--br-line)] px-2.5 py-2">{pick.van.last4}</td>
                        <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-right">{pick.van.safe} mi</td>
                        <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-right">+{Math.round(pick.margin ?? 0)} mi</td>
                      </>
                    ) : <td className="border-b border-[var(--br-line)] px-2.5 py-2 font-bold text-[var(--br-bad)]" colSpan={4}>{pick.note || 'No charged van has enough range'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {groups.map(([flag, title]) => {
        const list = vans.filter((v) => v.flag === flag)
        if (!list.length) return null
        const tone = flag === 'red' ? 'border-[#DC2626] bg-[#FEF2F2]' : flag === 'orange' ? 'border-[#EA580C] bg-[#FFF7ED]' : flag === 'yellow' ? 'border-[#CA8A04] bg-[#FEFCE8]' : flag === 'ok' ? 'border-[#16A34A] bg-[#F0FDF4]' : 'border-[#9CA3AF] bg-[#F9FAFB]'
        return (
          <div key={flag} className={`my-2.5 rounded-[10px] border-l-[5px] px-3 py-2.5 ${tone}`}>
            <h4 className="mb-1 text-sm font-extrabold">{title} ({list.length})</h4>
            <ul className="list-none p-0 text-sm">
              {list.map((van) => <li key={van.last4} className="py-0.5"><VanLine van={van} flag={flag} tz={tz} /></li>)}
            </ul>
          </div>
        )
      })}
      <p className="mt-2 text-xs text-[var(--br-muted)]">{vans.length} {snap.station} EDVs · names from Cortex Fleet matched by VIN{signout ? ` (${signout} from the sign-out sheet)` : ''}{charge.ambiguous ? ` · ${charge.ambiguous} van(s) skipped: VIN match was ambiguous` : ''}.</p>
      <p className="mt-2 text-[13px] text-[var(--br-warn)]">⚠ Reminder: keep Service Type Compliance at 95% or higher, even if we have to swap vans.</p>
    </section>
  )
}

function VanLine({ van, flag, tz }: { van: EdvVan; flag: string; tz: string }) {
  let extra = ''
  if (flag === 'noreading') extra = ` (last seen ${seenIn(van.lastContact, tz)})`
  else {
    extra = ` ${van.dte ?? ''} mi / ${van.soc === null || van.soc === undefined ? '?' : van.soc}%${van.chargingLabel ? ` (${van.chargingLabel})` : ''}`
    if (flag === 'orange' || flag === 'yellow') extra += `, ok up to ~${van.safe ?? ''} mi`
  }
  return (
    <>
      <b>{van.name}{van.inMaintenance ? <span className="ml-1 inline-block size-2 rounded-full bg-[var(--br-bad)] align-middle" title="In maintenance" aria-label="In maintenance" /> : null}</b>
      <span className="ml-1 text-xs text-[var(--br-muted)]">VIN …{van.last4}</span>
      {extra}
    </>
  )
}
