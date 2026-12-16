import { useCallback, useEffect, useState } from 'react'
import { STATIONS } from '../../config/stations'
import { POLL_MS } from '../../config/timing'
import { useStation } from '../../context/StationContext'
import { btnPrimary, Crumbs, EmptyState, StatCard } from '../../components/ui'
import { longDate, nowClock, todayIn } from '../../lib/time'
import { usePolling } from '../../lib/usePolling'
import { loadMorningCount } from './api'
import { MORNING_FIELDS, latestFor, morningFoot, updateLabel, type MorningRecord } from './logic'

export function MorningCountPage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [recs, setRecs] = useState<MorningRecord[] | null>(null)
  const [day, setDay] = useState('')

  const refresh = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    let live = true
    const today = todayIn(cfg.tz)
    setDay(today)
    setLoading(true)
    setError('')
    loadMorningCount(station, today)
      .then((rows) => {
        if (!live) return
        setRecs(rows)
        setStatus(`Checked ${nowClock(cfg.tz, true)} ${cfg.zone} · ${longDate(today)}`)
      })
      .catch(() => {
        if (!live) return
        setRecs(null)
        setError('Could not read the Morning Count sheet. Press Refresh to try again.')
        setStatus('')
      })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [station, cfg.tz, cfg.zone, tick])

  usePolling(refresh, POLL_MS.morningCount, !loading)

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'Morning Route & Shift Count' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Morning Route & Shift Count · {station}</h2>
        <button type="button" className={btnPrimary} onClick={refresh} disabled={loading}>{loading ? 'Refreshing…' : '↻ Refresh'}</button>
      </div>
      <p className="mb-3.5 max-w-3xl text-[var(--br-muted)]">
        Counts recorded this morning, in {cfg.zone} ({cfg.tz.replace('_', ' ')}). Routes come from Cortex; driver, BUD, Lead DA, Training and Van Maintenance counts come from the scheduling roster.
      </p>
      <div className={`mb-4 min-h-[18px] text-[13px] ${error ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{error || status}</div>
      {loading && !recs && !error ? <EmptyState title="Loading today's counts…" /> : null}
      {!loading && error ? null : null}
      {!error && recs && recs.length === 0 ? (
        <EmptyState title={`No count recorded yet for today.`} detail="Today's numbers appear here after the first update. Press Refresh to check again." />
      ) : null}
      {!error && recs && recs.length > 0 ? (
        <>
          <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
            {MORNING_FIELDS.map((field) => {
              const latest = latestFor(recs, field.k)
              return (
                <StatCard
                  key={field.k}
                  k={field.label}
                  v={latest ? String(latest[field.k]) : '—'}
                  s={latest ? `as of ${latest.time} ${cfg.zone}` : 'not recorded yet'}
                  tone={field.hot ? 'hot' : latest ? '' : 'warn'}
                />
              )
            })}
          </div>
          <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
            <h3 className="text-base font-extrabold">Updates today</h3>
            <p className="mb-3 text-[13px] text-[var(--br-muted)]">Every update recorded so far, newest first. Times are {cfg.zone}.</p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse whitespace-nowrap text-sm">
                <thead>
                  <tr>
                    {['Time', 'Update', 'Routes', 'Drivers', 'BUD', 'Lead DA', 'Training', 'Van Maint.', 'Reductions', 'Notes'].map((h, i) => (
                      <th key={h} className={`border-b border-[var(--br-line)] bg-[#fafafa] px-2.5 py-2 text-xs font-bold uppercase tracking-wide text-[var(--br-muted)] ${i === 1 || i === 9 ? 'text-left' : 'text-right'} ${i === 0 ? 'text-left' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...recs].reverse().map((rec, index) => {
                    const label = updateLabel(rec.type)
                    return (
                      <tr key={`${rec.order}-${rec.time}`} className={index === 0 ? 'bg-[#fff7f7]' : ''}>
                        <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-left">{rec.time}</td>
                        <td className="border-b border-[var(--br-line)] px-2.5 py-2 text-left">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${label.kind === 'x' ? 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]' : 'bg-[var(--br-good-bg)] text-[var(--br-good)]'}`}>{label.text}</span>
                        </td>
                        {MORNING_FIELDS.map((field) => (
                          <td key={field.k} className="border-b border-[var(--br-line)] px-2.5 py-2 text-right">{rec[field.k] === null ? '' : String(rec[field.k])}</td>
                        ))}
                        <td className="min-w-[140px] whitespace-normal border-b border-[var(--br-line)] px-2.5 py-2 text-left text-[var(--br-muted)]">{rec.notes}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <p className="text-[12.5px] text-[var(--br-muted)]">{morningFoot(day, station)}</p>
        </>
      ) : null}
    </>
  )
}
