import { Fragment, useState } from 'react'
import { SHEETS } from '../../config/endpoints'
import { STATIONS } from '../../config/stations'
import { useStation } from '../../context/StationContext'
import { btnPrimary, Crumbs, EmptyState, Note, StatCard } from '../../components/ui'
import { fetchSheetObjects } from '../../lib/gviz'
import { clock, todayIn } from '../../lib/time'
import { clockMinutesLabel, filterPace, lateText, PACE_REASONS, PACE_STALE_MIN, paceCounts, primaryDriver, type PaceRow } from './logic'

interface PaceData { date: string; pulledAt?: string; builtAt?: string; rows?: PaceRow[]; notes?: string[]; standupsAvailable?: boolean; standupsFrom?: string; source?: string; count?: { ok?: number; tooEarly?: number; notStarted?: number }; allMsg?: string }

export function PacePage() {
  const { station } = useStation()
  const cfg = STATIONS[station]
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [message, setMessage] = useState<{ title: string; detail?: string; bad?: boolean } | null>(null)
  const [data, setData] = useState<PaceData | null>(null)
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState('')
  const [draft, setDraft] = useState('')
  const [allText, setAllText] = useState('')
  const [copied, setCopied] = useState('')

  async function submit() {
    setBusy(true)
    setMessage(null)
    setStatus('Reading the newest on-road capture…')
    const today = todayIn(cfg.tz)
    try {
      const rows = await fetchSheetObjects(SHEETS.paceCheck, 'PaceCheck', { timeoutMs: 25000, mustHave: 'station' })
      const row = rows.find((item) => String(item.station).toUpperCase() === station)
      if (!row) { setData(null); setMessage({ title: `No pace data for ${station} yet.`, detail: 'It is built after each on-road capture (every 30 minutes from 12:15 PM ET). Press Submit again after the next one.' }); setStatus(''); return }
      const parts = Number(row.parts) || 1
      let parsed: PaceData | null = null
      try { parsed = JSON.parse(Array.from({ length: parts }, (_, index) => row[`json${index + 1}`] || '').join('')) as PaceData } catch { parsed = null }
      if (String(row.status).toLowerCase() !== 'ok' || !parsed?.rows) { setData(null); setMessage({ title: 'The pace data could not be read.', detail: `The ${station} row is unreadable or marked ${row.status || 'empty'}.`, bad: true }); setStatus(''); return }
      if (parsed.date !== today) { setData(null); setMessage({ title: 'No pace data for today yet.', detail: `The newest pace check for ${station} is from ${parsed.date}. Today's first one is built after the first on-road capture (12:15 PM ET).` }); setStatus(''); return }
      setData(parsed)
      const pulled = Date.parse(parsed.pulledAt || '')
      const age = Math.round((Date.now() - pulled) / 60000)
      setStatus(`Last updated ${clock(pulled, cfg.tz)} ${cfg.zone} (${age < 1 ? 'just now' : `${age} min ago`}). Built ${clock(parsed.builtAt, cfg.tz)}.`)
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      setMessage({ title: 'Could not read the data.', detail: /not csv|missing/.test(text) ? `The sheet is not link-shared or the tab is missing (${text}).` : `Check the connection and press Submit again (${text}).`, bad: true })
      setStatus('')
    } finally { setBusy(false) }
  }

  const rows = data?.rows || []
  const { flagged, watch, counts } = paceCounts(rows)
  const shown = filterPace(flagged, watch, filter)
  const age = data?.pulledAt ? Math.round((Date.now() - Date.parse(data.pulledAt)) / 60000) : 0
  const filters: [string, string][] = [['all', `All flagged (${flagged.length})`], ['slow', `Moving too slowly (${counts.slow})`], ['slowLate', `Slow + late start (${counts.slowLate})`], ['late', `Started late (${counts.late})`], ['earlier', `Behind from earlier (${counts.earlier})`], ['watch', `Watch (${watch.length})`]]

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'Pace check' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Pace check · {station}</h2>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => { void submit() }}>{busy ? 'Reading…' : '▶ Submit'}</button>
      </div>
      <p className="mb-3 max-w-4xl text-[var(--br-muted)]">Press <b>Submit</b> to list every driver whose current pace projects a clock-out more than 10 hours after their stand-up, even when Cortex's bar says they are not behind yet. Each row says whether the driver is moving too slowly, started late, or is behind from earlier. Click a row for the pace graph and a draft pace-check message.</p>
      <Note kind="warn"><b>Practice mode.</b> This page only writes message text for you to copy. It sends nothing: no Discord, no Quo, no text.</Note>
      {status ? <p className="mb-2 text-[13px] text-[var(--br-muted)]" role="status">{status}</p> : null}
      {data && age > PACE_STALE_MIN ? <Note kind="warn">This pace check is {age} minutes old. A capture should arrive about every 30 minutes; if it is late, request a refresh from the Late RTS page.</Note> : null}
      {data?.notes?.map((note) => <Note key={note}>{note}</Note>)}
      {data && data.standupsAvailable === false ? <Note kind="warn">No sign-out stand-up list was available for this capture, so planned departure is used for every route.</Note> : null}
      {message ? <EmptyState title={message.title} detail={message.detail} bad={message.bad} /> : null}
      {data ? (
        <>
          <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
            <StatCard k="Flagged (past 10 h)" v={flagged.length} tone={flagged.length ? 'alert' : ''} />
            <StatCard k="Moving too slowly" v={counts.slow + counts.slowLate} />
            <StatCard k="Started late" v={counts.late + counts.slowLate} />
            <StatCard k="Behind from earlier" v={counts.earlier} />
            <StatCard k="Watch (within 30 min)" v={watch.length} tone={watch.length ? 'warn' : ''} />
            <StatCard k="On track" v={data.count?.ok || 0} />
            <StatCard k="Too early to project" v={(data.count?.tooEarly || 0) + (data.count?.notStarted || 0)} />
          </div>
          {!flagged.length && !watch.length ? <Note>Nobody is projected past 10 hours at their current pace right now.</Note> : null}
          <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter">
            {filters.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} className={`rounded-full border px-3 py-1 text-[13px] font-bold ${filter === id ? 'border-[var(--br-ink)] bg-[var(--br-ink)] text-white' : 'border-[var(--br-line)] bg-white'}`} onClick={() => { setFilter(id); setOpen('') }}>{label}</button>)}
          </div>
          <div className="mb-4 overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
            <table className="w-full border-collapse text-sm">
              <thead><tr>{['Route', 'Driver', 'Why flagged', 'Stops', 'Pace', 'Cortex bar', 'Left station', 'Clock-out at this pace', 'Past 10 h', ''].map((heading) => <th key={heading || 'act'} className="whitespace-nowrap border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase text-[var(--br-muted)]">{heading}</th>)}</tr></thead>
              <tbody>
                {shown.length === 0 ? <tr><td colSpan={10} className="px-3 py-3 text-[var(--br-muted)]">{filter === 'watch' ? 'Nobody is within 30 minutes of the 10-hour mark.' : 'Nobody in this group.'}</td></tr> : shown.map((row) => {
                  const who = primaryDriver(row)
                  const reason = PACE_REASONS[row.reason || ''] || [row.reason || '', '']
                  return (
                    <Fragment key={row.code}>
                      <tr className={row.status === 'flag' ? 'bg-[#fff7f7]' : ''}>
                        <td className="whitespace-nowrap px-2 py-2 font-bold">{row.code}</td>
                        <td className="px-2 py-2"><b>{who.label}</b>{who.note ? <span className="ml-1 rounded-full bg-[#f3f4f6] px-2 py-0.5 text-xs font-bold">{who.note}</span> : null}{who.helpers.map((helper) => <div key={helper} className="text-xs text-[var(--br-muted)]">{helper}</div>)}</td>
                        <td className="px-2 py-2"><span className="rounded-full bg-[var(--br-warn-bg)] px-2 py-0.5 text-xs font-bold text-[var(--br-warn)]">{row.status === 'watch' ? `Watch: ${reason[0].toLowerCase()}` : reason[0]}</span></td>
                        <td className="px-2 py-2">{row.done}/{row.total}</td>
                        <td className="px-2 py-2">{row.pace}%</td>
                        <td className="px-2 py-2">{row.behind > 0 ? `${row.behind} min behind` : row.behind < 0 ? `${-row.behind} min ahead` : 'on plan'}</td>
                        <td className={`px-2 py-2 ${row.lateStart ? 'font-bold' : ''}`}>{lateText(row)}</td>
                        <td className="px-2 py-2">{clockMinutesLabel(row.projOut)}</td>
                        <td className="px-2 py-2">{row.over > 0 ? `+${row.over} min` : `${-row.over} min to spare`}</td>
                        <td className="px-2 py-2"><button type="button" className="font-extrabold text-[var(--br-red)]" onClick={() => { setOpen(open === row.code ? '' : row.code); setDraft(''); setCopied('') }}>{open === row.code ? 'Hide' : 'Details'}</button></td>
                      </tr>
                      {open === row.code ? (
                        <tr><td colSpan={10} className="bg-[#fafafa] px-3 py-3">
                          <div className="grid gap-4 lg:grid-cols-2">
                            <div>
                              <h4 className="mb-1 font-extrabold">{row.code} · pace graph</h4>
                              {row.plan && row.act ? <PaceGraph row={row} /> : <p className="text-sm text-[var(--br-muted)]">This capture has no stop series for a graph.</p>}
                              <p className="mt-1 text-xs text-[var(--br-muted)]">Solid red = stops actually done. Dashed grey = Amazon's planned stop end times. Dotted red = the rest of the route at the current pace.</p>
                            </div>
                            <div className="text-sm">
                              <p>Pace vs Amazon plan: {row.pace}% ({row.sph} stops/hr vs plan {row.planSph}/hr, {row.paceBasis})</p>
                              <p>Stand-up: {row.standup ? `${row.standup.txt} (sign-out sheet)` : `none (${row.standupWhy || 'no match'})`}</p>
                              <p>Left station: {row.depAct == null ? 'not yet' : `${clockMinutesLabel(row.depAct)} · ${lateText(row)}`}</p>
                              <p>Clock-out at this pace: {clockMinutesLabel(row.projOut)} · 10-hour mark {clockMinutesLabel(row.limit || 0)}</p>
                              <p className="mt-2 font-bold text-[var(--br-warn)]">PRACTICE MODE: copy it yourself, nothing is sent from here.</p>
                              <button type="button" className={`${btnPrimary} mt-2`} onClick={() => setDraft(row.msg || '')}>Generate message</button>
                              {draft ? <><textarea className="mt-2 min-h-32 w-full rounded-lg border border-[var(--br-line)] p-2" aria-label={`Message to ${row.name || row.code}`} value={draft} onChange={(event) => setDraft(event.target.value)} /><button type="button" className="mt-1 font-bold text-[var(--br-red)]" onClick={() => { void navigator.clipboard.writeText(draft).then(() => setCopied('Copied.'), () => setCopied('Select the text and copy it by hand.')) }}>Copy</button> {copied}</> : null}
                            </div>
                          </div>
                        </td></tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          {flagged.length ? (
            <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
              <h3 className="font-extrabold">Message to everyone flagged</h3>
              <p className="mb-2 text-[13px] text-[var(--br-muted)]">One combined note for the group chat. Edit it before you use it.</p>
              <button type="button" className={btnPrimary} onClick={() => setAllText(data.allMsg || '')}>Generate for all flagged</button>
              {allText ? <textarea className="mt-2 min-h-32 w-full rounded-lg border border-[var(--br-line)] p-2" aria-label="Message to all flagged drivers" value={allText} onChange={(event) => setAllText(event.target.value)} /> : null}
            </section>
          ) : null}
          <details className="mb-3 rounded-xl border border-[var(--br-line)] bg-white p-3" open><summary className="cursor-pointer font-extrabold">How the flag works</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm"><li>Pace is Amazon's planned minutes divided by the minutes actually taken over the last 90 minutes of stops.</li><li>Projected clock-out is the last stop at that pace, plus planned drive back, plus 15 minutes of check-in, plus 30 minutes if no break has been taken.</li><li>Flagged means projected past stand-up + 10 hours. Watch means within 30 minutes before it.</li><li>Nothing is projected until a driver has 20 stops done and 60 minutes since the first stop.</li></ol>
          </details>
          <p className="text-xs text-[var(--br-muted)]">Source: {data.source || 'Late RTS history'}{data.standupsFrom ? `; stand-ups from ${data.standupsFrom}` : ''}. {rows.length} routes checked. Times are {cfg.zone}. Practice mode: nothing is sent.</p>
        </>
      ) : null}
    </>
  )
}

export function PaceGraph({ row }: { row: PaceRow }) {
  const plan = row.plan || []
  const act = row.act || []
  if (!plan.length || !act.length || !row.limit || row.projLast == null || row.shiftStart == null) return null
  const width = 760
  const height = 310
  const left = 40
  const right = 14
  const top = 42
  const bottom = 28
  const xs = [plan[0]?.[0] || 0, act[0]?.[0] || 0, row.projOut, row.limit, row.projLast, row.shiftStart]
  const x0 = Math.floor((Math.min(...xs) - 10) / 60) * 60
  const x1 = Math.max(...xs) + 15
  const X = (minute: number) => left + (minute - x0) / (x1 - x0) * (width - left - right)
  const Y = (stops: number) => top + (1 - stops / row.total) * (height - top - bottom)
  const path = (points: number[][]) => points.map((point, index) => `${index ? 'L' : 'M'}${X(point[0] || 0).toFixed(1)} ${Y(point[1] || 0).toFixed(1)}`).join(' ')
  const now = act[act.length - 1]?.[0] || 0
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded-[10px] border border-[var(--br-line)] bg-white" role="img" aria-label={`Pace graph for ${row.code}`}>
      <path d={path(plan)} fill="none" stroke="#6B7280" strokeWidth="2" strokeDasharray="6 5" />
      <path d={path(act)} fill="none" stroke="#C8102E" strokeWidth="3" />
      <path d={`M${X(now)} ${Y(row.done)} L${X(row.projLast)} ${Y(row.total)}`} fill="none" stroke="#C8102E" strokeWidth="2" strokeDasharray="3 4" />
      <text x={X(row.projOut) - 4} y={Y(row.total * 0.12)} textAnchor="end" fontSize="11">Clock-out {clockMinutesLabel(row.projOut)}</text>
    </svg>
  )
}
