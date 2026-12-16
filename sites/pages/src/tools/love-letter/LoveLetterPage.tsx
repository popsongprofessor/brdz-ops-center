import { useEffect, useMemo, useState } from 'react'
import { SHEETS } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, Note } from '../../components/ui'
import { fetchSheetObjects } from '../../lib/gviz'
import { todayIn } from '../../lib/time'
import { LLEngine as E } from './engine'

type Kind = 'First' | 'Last'
type Part = { vals: Record<string, string>; src: Record<string, string>; lbl: Record<string, string>; seen: Record<string, string> }
type Draft = { first: Part; last: Part; copied: Record<string, unknown>; live?: { openRoutes?: string[]; snapClock?: string; poor?: { code: string; driver: string; behind: number }[]; lastDepClock?: string } }

const GROUPS: Record<Kind, { group: string; hint?: string; fields: { f: string; label: string; area?: number; toggle?: boolean; ov?: boolean; locked?: string }[] }[]> = {
  First: [
    { group: 'Routes and staffing', hint: 'Green numbers come from the latest Morning Count update. LD and first day training are left out of the letter when 0.', fields: [
      { f: 'routes', label: 'Total routes' }, { f: 'c0', label: 'C0 (cycle 0)' }, { f: 'ld', label: 'LD (lead driver)' }, { f: 'sweeps', label: 'SWEEPS (sweeper blocks)' },
      { f: 'fdt', label: 'First day training' }, { f: 'vto', label: 'VTO spots given' }, { f: 'buds', label: 'BUDs given' }, { f: 'budNote', label: 'BUD note' },
    ] },
    { group: 'Pickups and HUB', hint: 'The Last letter reuses these two numbers.', fields: [{ f: 'pickups', label: 'Total pickups' }, { f: 'hub', label: 'HUB stops' }] },
    { group: 'Call-outs and arrivals', hint: 'Blank prints N/A.', fields: [{ f: 'early', label: 'Early call-outs' }, { f: 'late', label: 'Late call-outs' }, { f: 'ncns', label: 'NCNS' }, { f: 'lateArr', label: 'Late arrivals' }] },
    { group: 'Closing lines', fields: [{ f: 'staging', label: 'Staging line' }, { f: 'lastVan', label: 'Last van to leave' }, { f: 'sched', label: 'Scheduling line' }] },
  ],
  Last: [
    { group: 'Counts', fields: [
      { f: 'endLine', label: 'Opening line', area: 2 }, { f: 'done', label: 'Pickups completed' }, { f: 'ney', label: 'Netradyne hits' }, { f: 'dvic', label: 'POST DVIC completed' },
      { f: 'rts', label: 'Packages RTS' }, { f: 'neyTail', label: 'Netradyne wording' }, { f: 'rtsTail', label: 'RTS wording' },
    ] },
    { group: 'Override First-letter counts', hint: 'Only if pickups or HUB stops changed during the day.', fields: [
      { f: 'ovOn', label: 'Override the pickups total and HUB count', toggle: true }, { f: 'ovPickups', label: 'Override pickups total', ov: true }, { f: 'ovHub', label: 'Override HUB deliveries', ov: true },
    ] },
    { group: 'Checklist', hint: 'Unticked lines are left out of the letter.', fields: [
      { f: 'edv', label: 'All EDVs Charging', toggle: true }, { f: 'signin', label: 'Sign-in sheet uploaded', toggle: true },
      { f: 'phones', label: 'Phones charging', toggle: true }, { f: 'roster', label: 'Rostering/Sign out sheet complete', toggle: true },
    ] },
    { group: 'Incidents, pace, sweeps', fields: [
      { f: 'incidents', label: 'Incidents', area: 3 }, { f: 'pace', label: 'POOR PACE, one per line: Name (1h 20m)', area: 5 },
      { f: 'sweeps', label: 'SWEEPS', area: 5 }, { f: 'rescues', label: 'RESCUES', area: 3 },
    ] },
  ],
}

export function LoveLetterPage() {
  const { station } = useStation()
  const zone = E.STATIONS[station].zone as string
  const tz = E.STATIONS[station].tz as string
  const [date, setDate] = useState(() => todayIn(tz))
  const [kind, setKind] = useState<Kind>('First')
  const [draft, setDraft] = useState<Draft>(() => E.emptyDraft(station, todayIn(tz)) as Draft)
  const [status, setStatus] = useState('')
  const [copied, setCopied] = useState('')

  useEffect(() => {
    const today = String(E.todayFor(station, Date.now()))
    setDate(today)
    setDraft(E.loadDraft(localStorage, station, today) as Draft)
  }, [station])

  useEffect(() => { setDraft(E.loadDraft(localStorage, station, date) as Draft) }, [station, date])

  function update(field: string, value: string) {
    const next = structuredClone(draft)
    const part = kind === 'First' ? next.first : next.last
    E.setField(part, field, value)
    E.saveDraft(localStorage, next)
    setDraft(next)
  }

  async function refreshLive() {
    setStatus('Reading Morning Count and Late RTS…')
    const next = structuredClone(draft)
    try {
      const morning = await fetchSheetObjects(SHEETS.morningCount, station, { timeoutMs: 25000, mustHave: 'date' })
      const mc = E.morningFromRows(morning, date)
      const changed = E.applyLive(next.first, E.firstLiveFields(mc), `Morning Count ${mc?.time || ''}`.trim())
      setStatus(changed.length ? `Filled ${changed.join(', ')} from Morning Count.` : 'Morning Count read. No new numbers to fill.')
    } catch (error) {
      setStatus(`Morning Count: ${error instanceof Error ? error.message : 'could not read'}`)
    }
    try {
      const snaps = await fetchSheetObjects(SHEETS.lateRts, 'Snapshots', { timeoutMs: 25000, mustHave: 'station' })
      const live = E.liveFromSnapshot(E.pickSnapshot(snaps, station, date, 'live') || E.pickSnapshot(snaps, station, date, null))
      if (live?.lastDepClock && !next.first.src.lastVan) E.applyLive(next.first, { lastVan: live.lastDepClock }, 'Late RTS')
      if (live) next.live = live
    } catch { /* Late RTS is optional for the First letter */ }
    E.saveDraft(localStorage, next)
    setDraft(next)
  }

  const letter = useMemo(() => kind === 'First' ? E.buildFirst(draft.first.vals, date) : E.buildLast(draft.last.vals, draft.first.vals, date), [kind, draft, date])
  const live = (draft as Draft & { live?: { openRoutes?: string[]; snapClock?: string; poor?: { code: string; driver: string; behind: number }[] } }).live
  const checks = E.checks(kind, draft.first.vals, draft.last.vals, { morningRoutes: draft.first.seen.routes, openRoutes: live?.openRoutes, snapClock: live?.snapClock })
  const blocked = E.blocking(checks)

  async function copy() {
    if (blocked.length) { setCopied('Fill the missing fields before copying.'); return }
    try { await navigator.clipboard.writeText(letter); setCopied('Copied for Discord.') }
    catch { setCopied('Select the letter and copy it by hand.') }
  }

  const defs = kind === 'First' ? E.FIRST_DEFAULTS : E.LAST_DEFAULTS
  const part = kind === 'First' ? draft.first : draft.last

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch', to: '/dispatch' }, { label: 'Love Letter Builder' }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Love Letter Builder · {station}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => { const empty = E.resetDraft(localStorage, station, date); setDraft(empty) }}>Reset</button>
          <button type="button" className={btnPrimary} onClick={() => { void refreshLive() }}>Refresh live numbers</button>
        </div>
      </div>
      <p className="mb-3 max-w-4xl text-[var(--br-muted)]">One First and Last love letter for DII5 and DII4. Morning Count and Late RTS fill the numbers they know. The draft stays in this browser. Copy for Discord does not post anywhere.</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="text-sm font-bold">Date <input type="date" className="ml-2 rounded-lg border border-[var(--br-line)] px-2 py-1" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <div className="inline-flex rounded-full border border-[var(--br-line)] bg-white p-1" role="group" aria-label="Letter">
          {(['First', 'Last'] as const).map((item) => (
            <button key={item} type="button" aria-pressed={kind === item} className={`rounded-full px-4 py-1.5 font-bold ${kind === item ? 'bg-[var(--br-red)] text-white' : ''}`} onClick={() => setKind(item)}>{item}</button>
          ))}
        </div>
        <span className="text-sm text-[var(--br-muted)]">Times are {zone}</span>
      </div>
      {status ? <Note>{status}</Note> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          {GROUPS[kind].map((group) => (
            <section key={group.group} className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
              <h3 className="font-extrabold">{group.group}</h3>
              {group.hint ? <p className="mb-2 text-[13px] text-[var(--br-muted)]">{group.hint}</p> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                {group.fields.map((field) => {
                  const value = Object.prototype.hasOwnProperty.call(part.vals, field.f) ? String(part.vals[field.f] ?? '') : String((defs as Record<string, string>)[field.f] ?? '')
                  const locked = field.locked ? String(draft.first.vals[field.locked] ?? '') : ''
                  if (field.toggle) return <label key={field.f} className="flex items-center gap-2 text-sm font-bold sm:col-span-2"><input type="checkbox" checked={value === '1'} onChange={(event) => update(field.f, event.target.checked ? '1' : '0')} />{field.label}</label>
                  return (
                    <label key={field.f} className={`text-[13px] text-[var(--br-muted)] ${field.area ? 'sm:col-span-2' : ''}`}>{field.label}
                      {field.area ? <textarea className="mt-1 w-full rounded-lg border border-[var(--br-line)] p-2 text-[var(--br-ink)]" rows={field.area} value={field.locked ? locked : value} readOnly={!!field.locked} onChange={(event) => update(field.f, event.target.value)} /> : <input className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5 text-[var(--br-ink)]" value={field.locked ? locked : value} readOnly={!!field.locked} onChange={(event) => update(field.f, event.target.value)} />}
                      {part.src[field.f] === 'live' ? <span className="mt-1 block font-bold text-[var(--br-good)]">From {part.lbl[field.f] || 'live data'}</span> : null}
                    </label>
                  )
                })}
              </div>
            </section>
          ))}
          {live?.poor?.length ? <Note kind="warn">Finished and more than 60 min behind: {live.poor.map((row) => `${row.code} ${E.shortName(row.driver)} (${E.fmtMinutes(row.behind)})`).join('; ')}</Note> : null}
        </div>
        <div>
          <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-extrabold">{kind} letter</h3>
              <button type="button" className={btnPrimary} onClick={() => { void copy() }}>Copy for Discord</button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm">{letter}</pre>
            {copied ? <p className="mt-2 text-sm font-bold">{copied}</p> : null}
          </section>
          <ul className="space-y-1 text-sm">
            {checks.map((check: { level: string; text: string }) => <li key={check.text} className={check.level === 'bad' ? 'font-bold text-[var(--br-bad)]' : check.level === 'warn' ? 'text-[var(--br-warn)]' : 'text-[var(--br-muted)]'}>{check.text}</li>)}
          </ul>
        </div>
      </div>
    </>
  )
}
