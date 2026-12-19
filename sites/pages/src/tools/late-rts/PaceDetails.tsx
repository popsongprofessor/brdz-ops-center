import { useState } from 'react'
import type { StationId } from '../../config/stations'
import { btnPrimary } from '../../components/ui'
import { clock } from '../../lib/time'
import { PaceGraph } from '../pace/PacePage'
import { lateText } from '../pace/logic'
import { driverKey, fmtMin, guardFor, PACE_CFG, PACE_SEND_LIVE, reasonsFor, sendPaceText, driverText, displayName, type PaceRowX, type PaceText } from './pace'

const BY_KEY = 'lrBy'

const STATUS_TXT: Record<string, string> = {
  requested: 'Requested, waiting for the sender',
  sending: 'Sending',
  sent: 'Texted',
  failed: 'Not sent',
  blocked: 'Not sent (2-hour limit)',
  no_phone: 'Not sent (no phone on file)',
  expired: 'Not sent (expired)',
  practice: 'Practice only',
}

/** Small badge for the table and the side panel. */
export function BehindBadge({ row }: { row: PaceRowX }) {
  return <span className="whitespace-nowrap rounded-full bg-[var(--br-bad-bg)] px-2 py-0.5 text-xs font-extrabold text-[var(--br-bad)]" title={reasonsFor(row).map((x) => x.label).join(' · ')}>Behind +{row.over} min</span>
}

export function TextStatus({ station, row, texts, tz, zone }: { station: StationId; row: PaceRowX; texts: PaceText[]; tz: string; zone: string }) {
  const g = guardFor(texts, driverKey(station, row))
  if (!g.status || !g.at) return null
  return <span className="text-xs text-[var(--br-muted)]">{STATUS_TXT[g.status] ?? g.status} {clock(g.at, tz)} {zone}{g.why ? ` (${g.why})` : ''}</span>
}

export function PaceDetails({ station, row, texts, tz, zone, asOfTxt, sendBlock, onSent }: {
  station: StationId
  row: PaceRowX
  texts: PaceText[]
  tz: string
  zone: string
  asOfTxt?: string
  /** Why Send is off right now (stale pace data etc.), or '' */
  sendBlock: string
  onSent: () => void
}) {
  const [draft, setDraft] = useState(() => driverText(row, zone, asOfTxt))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null)
  const g = guardFor(texts, driverKey(station, row))
  const len = draft.trim().length
  const bad = len < PACE_CFG.MSG_MIN || draft.length > PACE_CFG.MSG_MAX
  const off = !PACE_SEND_LIVE ? 'Sending is not turned on yet. Copy the text for now.' : sendBlock || (g.blocked ? `This driver was texted at ${clock(g.at ?? 0, tz)} ${zone}. Next Pace Check text allowed after ${clock(g.untilMs ?? 0, tz)}.` : '')

  async function send() {
    if (busy || off || bad) return
    setBusy(true)
    setMsg(null)
    let by = ''
    try { by = localStorage.getItem(BY_KEY) || '' } catch { /* ignore */ }
    try {
      await sendPaceText(station, row, draft, by)
      setMsg({ text: `Text requested at ${clock(Date.now(), tz)} ${zone}. The Mac mini sends it from Quo Operations within about a minute; the status shows here after the next check.`, bad: false })
      onSent()
    } catch {
      setMsg({ text: 'Could not send the request. Check the connection and try again.', bad: true })
    } finally { setBusy(false) }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <h4 className="mb-1 font-extrabold">{row.code} · {displayName(row) || 'driver'} · pace graph</h4>
        {row.plan && row.act ? <PaceGraph row={row} /> : <p className="text-sm text-[var(--br-muted)]">This capture has no stop series for a graph.</p>}
        <p className="mt-1 text-xs text-[var(--br-muted)]">Solid red = stops actually done. Dashed grey = Amazon's planned stop end times. Dotted red = the rest of the route at the current pace.</p>
      </div>
      <div className="text-sm">
        <ul className="mb-2 list-disc space-y-0.5 pl-5">
          {reasonsFor(row).map((x) => <li key={x.key}><b>{x.label}:</b> {x.detail}</li>)}
        </ul>
        <p>Stops: {row.done} of {row.total} · pace {row.pace}% of plan{row.sph != null ? ` (${row.sph}/hr vs plan ${row.planSph ?? '—'}/hr)` : ''}</p>
        <p>Stand-up: {row.standup ? `${row.standup.txt} (sign-out sheet)` : `none (${row.standupWhy || 'no match'})`}</p>
        <p>Left station: {row.depAct == null ? 'not yet' : `${fmtMin(row.depAct)} · ${lateText(row)}`}</p>
        <p>Clock-out at this pace: <b>{fmtMin(row.projOut)}</b> · 10-hour mark {fmtMin(row.limit)} · <b>{row.over} min over</b></p>
        <label className="mt-2 block text-xs font-bold text-[var(--br-muted)]" htmlFor={`pace-msg-${row.code}`}>Text to the driver's personal phone (edit before sending)</label>
        <textarea id={`pace-msg-${row.code}`} className="mt-1 min-h-36 w-full rounded-lg border border-[var(--br-line)] p-2" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={busy || !!off || bad} title={off} onClick={() => { void send() }}>{busy ? 'Sending…' : 'Send text from Operations'}</button>
          <button type="button" className="font-bold text-[var(--br-red)]" onClick={() => { void navigator.clipboard.writeText(draft).then(() => setMsg({ text: 'Copied.', bad: false }), () => setMsg({ text: 'Select the text and copy it by hand.', bad: true })) }}>Copy</button>
          <span className={`text-xs ${draft.length > PACE_CFG.MSG_MAX ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{draft.length} / {PACE_CFG.MSG_MAX}</span>
          <TextStatus station={station} row={row} texts={texts} tz={tz} zone={zone} />
        </div>
        {off ? <p className="mt-1 text-xs font-bold text-[var(--br-warn)]">{off}</p> : null}
        {msg ? <p className={`mt-1 text-xs ${msg.bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-good)]'}`} role="status">{msg.text}</p> : null}
      </div>
    </div>
  )
}
