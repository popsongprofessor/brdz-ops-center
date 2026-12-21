import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { STATIONS, STATION_IDS, type StationId } from '../../config/stations'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, Note } from '../../components/ui'
import { clock, localMinutes, longDate, todayIn } from '../../lib/time'
import { NotFoundPage } from '../../pages/ComingSoonPage'
import { clearDone, loadChecklist, rememberName, saveList, savedName, setDone, type Scope } from './api'
import {
  checklistDef, cleanList, DAY_SHORT, DEFAULT_LISTS, dueLabel, itemsFor, itemState, sections, SHARED_TZ, summary,
  type ChecklistItem, type Done, type ItemState, type ListId,
} from './lists'

/* One checklist page per role (Checklists category). Each tick records who and when.
   The Dispatcher list follows the site's DII4 / DII5 toggle; the role lists cover both stations. */

const TOOL_LINKS: { to: string; name: string }[] = [
  { to: '/dispatch/board', name: 'Daily Dispatch Board' },
  { to: '/dispatch/dvic', name: 'DVIC 90-Second' },
  { to: '/dispatch/late-rts', name: 'Late RTS Risk' },
  { to: '/dispatch/edv-map', name: 'EDV Mileage Map' },
  { to: '/dispatch/love-letter', name: 'Love Letter Builder' },
  { to: '/dispatch/reminders', name: 'Driver Reminders' },
  { to: '/hr/swaps', name: 'Shift Swaps' },
  { to: '/hr/writeups', name: 'Attendance Write Ups' },
  { to: '/hr/discord-flags', name: 'HR Flags' },
  { to: '/fleet/vehicle-flags', name: 'Vehicle Flags' },
  { to: '/fleet/pave', name: 'PAVE Damage' },
  { to: '/planning/offers', name: 'Offer Forecast' },
  { to: '/planning/drivers', name: 'Driver Performance' },
  { to: '/planning/vans', name: 'Van Planning' },
]

const STATE_CHIP: Record<ItemState, { label: string; cls: string }> = {
  done: { label: 'Done', cls: 'bg-[var(--br-good-bg)] text-[var(--br-good)]' },
  late: { label: 'Late', cls: 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]' },
  soon: { label: 'Due soon', cls: 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]' },
  open: { label: '', cls: '' },
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n, 12)).toISOString().slice(0, 10)
}

interface ListData { items: ChecklistItem[]; custom: boolean; done: Record<string, Done>; shared: boolean }

function useList(station: Scope, date: string, list: ListId, tick: number, enabled = true) {
  const [data, setData] = useState<ListData | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    if (!enabled) return
    try {
      const got = await loadChecklist(station, date, list)
      setData({ items: got.items || DEFAULT_LISTS[list], custom: !!got.items, done: got.done, shared: got.shared })
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [station, date, list, enabled])
  useEffect(() => { void reload() }, [reload, tick])
  return { data, setData, error, reload }
}

export function ChecklistPage() {
  const { list: listParam } = useParams()
  const def = checklistDef(listParam)
  const { station: ctxStation, setStation } = useStation()
  const list: ListId = def?.id || 'ops-manager'
  const scope: Scope = def?.perStation ? ctxStation : 'ALL'
  const { tz, zone } = def?.perStation ? STATIONS[ctxStation] : SHARED_TZ
  const [now, setNow] = useState(() => Date.now())
  const today = todayIn(tz, now)
  const [date, setDate] = useState(today)
  useEffect(() => setDate(todayIn(tz)), [tz])
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); setTick((n) => n + 1) }, 60_000)
    return () => clearInterval(t)
  }, [])

  const [name, setName] = useState(savedName)
  const [busy, setBusy] = useState('')
  const [editing, setEditing] = useState<ChecklistItem[] | null>(null)
  const [saveError, setSaveError] = useState('')
  useEffect(() => { setEditing(null); setSaveError('') }, [list, scope])

  const main = useList(scope, date, list, tick, !!def?.live)
  const nowMinutes = localMinutes(now, tz)

  if (!def) return <NotFoundPage />
  const crumbs = <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Checklists', to: '/checklists' }, { label: def.name }]} />
  if (!def.live) {
    return (
      <>
        {crumbs}
        <h2 className="text-[22px] font-extrabold">{def.name}</h2>
        <Note>Coming soon. The Ops Manager checklist is being built first.</Note>
      </>
    )
  }

  const items = main.data ? itemsFor(main.data.items, date) : []
  const done = main.data?.done || {}
  const sum = summary(items, done, date, today, nowMinutes)
  const where = def.perStation ? ctxStation : 'both stations'

  async function toggle(item: ChecklistItem) {
    if (!main.data) return
    const who = name.trim()
    const isDone = !!done[item.id]
    if (!isDone && !who) { setSaveError('Type your name first, so the check-off shows who did it.'); return }
    setSaveError('')
    setBusy(item.id)
    try {
      if (isDone) {
        await clearDone(scope, date, list, item.id, main.data.shared)
        main.setData((d) => { if (!d) return d; const next = { ...d.done }; delete next[item.id]; return { ...d, done: next } })
      } else {
        rememberName(who)
        const rec = await setDone(scope, date, list, item.id, who, main.data.shared)
        if (rec) main.setData((d) => (d ? { ...d, done: { ...d.done, [item.id]: rec } } : d))
      }
    } catch (err) {
      setSaveError(`Didn't save: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy('')
    }
  }

  async function saveEdit(next: ChecklistItem[] | null) {
    if (!main.data) return
    setSaveError('')
    try {
      await saveList(scope, list, next ? cleanList(next) : null, main.data.shared)
      setEditing(null)
      await main.reload()
    } catch (err) {
      setSaveError(`Didn't save the list: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <>
      {crumbs}
      <h2 className="text-[22px] font-extrabold">{def.name}{def.perStation ? ` · ${ctxStation}` : ''}</h2>
      <p className="mb-4 max-w-3xl text-[var(--br-muted)]">Tick each task when it's done. Each tick saves your name and the time. Times are {def.perStation ? `${ctxStation} local` : 'Eastern'} ({zone}).</p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {def.perStation ? (
          <>
            {STATION_IDS.map((s) => (
              <button key={s} type="button" className={s === ctxStation ? btnPrimary : btn} aria-pressed={s === ctxStation} onClick={() => setStation(s)}>{s}</button>
            ))}
            <span className="mx-2 h-6 w-px bg-[var(--br-line)]" />
          </>
        ) : null}
        <button type="button" className={btn} aria-label="Previous day" onClick={() => setDate((d) => addDays(d, -1))}>‹</button>
        <input type="date" className="rounded-lg border border-[var(--br-line)] px-2 py-1.5 text-sm" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
        <button type="button" className={btn} aria-label="Next day" disabled={date >= today} onClick={() => setDate((d) => addDays(d, 1))}>›</button>
        {date !== today ? <button type="button" className={btn} onClick={() => setDate(today)}>Today</button> : null}
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm font-bold">
          Your name
          <input className="ml-2 rounded-lg border border-[var(--br-line)] px-2 py-1.5 font-normal" value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last" maxLength={40} />
        </label>
        {main.data ? (
          <div className="text-sm font-bold" role="status">
            {longDate(date)}: {sum.complete} of {sum.total} done{sum.late ? <span className="text-[var(--br-bad)]"> · {sum.late} late</span> : null}
          </div>
        ) : null}
      </div>

      {main.data && !main.data.shared ? <Note kind="warn">Shared saving isn't switched on yet, so ticks and list changes save on this device only.</Note> : null}
      {main.error ? <Note kind="bad">Couldn't load the checklist: {main.error}</Note> : null}
      {saveError ? <Note kind="bad">{saveError}</Note> : null}

      {list === 'ops-manager' ? (
        <div className="mb-5 grid gap-3 sm:grid-cols-2">
          {STATION_IDS.map((s) => <DispatcherProgress key={s} station={s} tick={tick} now={now} />)}
        </div>
      ) : null}

      {editing ? (
        <ListEditor
          items={editing}
          onChange={setEditing}
          onCancel={() => setEditing(null)}
          onSave={() => void saveEdit(editing)}
          onReset={() => { if (window.confirm(`Put the ${def.name}${def.perStation ? ` for ${ctxStation}` : ''} back to the starting list?`)) void saveEdit(null) }}
        />
      ) : main.data ? (
        <>
          {items.length === 0 ? <Note>Nothing on this list for {longDate(date)}.</Note> : null}
          {sections(items).map((group) => (
            <section key={group.name} className="mb-5">
              <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--br-muted)]">{group.name}</h3>
              <ul className="divide-y divide-[var(--br-line)] rounded-[14px] border border-[var(--br-line)] bg-white">
                {group.items.map((item) => {
                  const rec = done[item.id]
                  const state = itemState(item, rec, date, today, nowMinutes)
                  const chip = STATE_CHIP[state]
                  return (
                    <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                      <input
                        id={`ck-${item.id}`}
                        type="checkbox"
                        className="mt-1 size-5 shrink-0 accent-[var(--br-red)]"
                        checked={!!rec}
                        disabled={busy === item.id}
                        onChange={() => void toggle(item)}
                      />
                      <div className="min-w-0 flex-1">
                        <label htmlFor={`ck-${item.id}`} className={`cursor-pointer font-semibold ${rec ? 'text-[var(--br-muted)] line-through' : ''}`}>{item.text}</label>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--br-muted)]">
                          <span>{item.due ? `By ${dueLabel(item.due)}` : 'Any time'}</span>
                          {item.days?.length ? <span>· {item.days.map((d) => DAY_SHORT[d]).join(', ')}</span> : null}
                          {chip.label ? <span className={`rounded-full px-2 py-px text-xs font-bold ${chip.cls}`}>{chip.label}</span> : null}
                          {rec ? <span>{rec.by} at {clock(rec.at, tz)}{rec.note ? ` · ${rec.note}` : ''}</span> : null}
                          {item.link ? <Link to={item.link} className="font-semibold text-[var(--br-red)] no-underline">Open tool</Link> : null}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btn} onClick={() => setEditing(main.data!.items.map((it) => ({ ...it })))}>Edit list</button>
            <span className="text-sm text-[var(--br-muted)]">{main.data.custom ? 'Edited list.' : 'Starting list.'} Changes apply to {where} from now on.</span>
          </div>
        </>
      ) : (
        <Note>Loading…</Note>
      )}
    </>
  )
}

/** Today's Dispatcher checklist progress for one station, shown on the Ops Manager list. */
function DispatcherProgress({ station, tick, now }: { station: StationId; tick: number; now: number }) {
  const { setStation } = useStation()
  const tz = STATIONS[station].tz
  const today = todayIn(tz, now)
  const { data } = useList(station, today, 'dispatcher', tick)
  const nowMinutes = localMinutes(now, tz)
  const items = data ? itemsFor(data.items, today) : []
  const sum = summary(items, data?.done || {}, today, today, nowMinutes)
  const late = items.filter((it) => itemState(it, data?.done[it.id], today, today, nowMinutes) === 'late')
  return (
    <div className="rounded-[14px] border border-[var(--br-line)] bg-white px-4 py-3">
      <div className="text-[13px] font-bold uppercase tracking-wide text-[var(--br-muted)]">Dispatcher checklist · {station} today</div>
      {data ? (
        <>
          <div className="mt-1 text-lg font-extrabold">
            {sum.complete} of {sum.total} done{sum.late ? <span className="text-[var(--br-bad)]"> · {sum.late} late</span> : null}
          </div>
          {late.length ? <ul className="mt-1 list-disc pl-5 text-sm text-[var(--br-bad)]">{late.slice(-5).map((it) => <li key={it.id}>{dueLabel(it.due)} · {it.text}</li>)}{late.length > 5 ? <li>and {late.length - 5} earlier</li> : null}</ul> : null}
        </>
      ) : <div className="mt-1 text-sm text-[var(--br-muted)]">Loading…</div>}
      <Link to="/checklists/dispatcher" onClick={() => setStation(station)} className="mt-1 inline-block text-sm font-semibold text-[var(--br-red)]">Open {station} dispatcher list</Link>
    </div>
  )
}

function ListEditor({ items, onChange, onCancel, onSave, onReset }: {
  items: ChecklistItem[]
  onChange: (next: ChecklistItem[]) => void
  onCancel: () => void
  onSave: () => void
  onReset: () => void
}) {
  const set = (i: number, patch: Partial<ChecklistItem>) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)))
  const move = (i: number, by: number) => {
    const j = i + by
    if (j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    onChange(next)
  }
  const input = 'rounded-lg border border-[var(--br-line)] px-2 py-1.5 text-sm'
  return (
    <div className="mb-5">
      <Note>Each task has a section, a done-by time (leave blank for any time), the tool it opens, and the days it applies (none ticked = every day).</Note>
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.id} className="rounded-[14px] border border-[var(--br-line)] bg-white p-3" aria-label={`Task ${i + 1}`}>
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${input} w-32`} value={it.section} onChange={(e) => set(i, { section: e.target.value })} aria-label="Section" placeholder="Section" />
              <input className={`${input} w-36`} type="time" value={it.due || ''} onChange={(e) => set(i, { due: e.target.value })} aria-label="Done by" />
              <input className={`${input} min-w-56 flex-1`} value={it.text} onChange={(e) => set(i, { text: e.target.value })} aria-label="Task" placeholder="Task" />
              <select className={input} value={it.link || ''} onChange={(e) => set(i, { link: e.target.value })} aria-label="Tool">
                <option value="">No tool link</option>
                {TOOL_LINKS.map((t) => <option key={t.to} value={t.to}>{t.name}</option>)}
              </select>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              {DAY_SHORT.map((d, n) => (
                <label key={d} className="flex items-center gap-1">
                  <input type="checkbox" checked={!!it.days?.includes(n)} onChange={(e) => set(i, { days: e.target.checked ? [...(it.days || []), n] : (it.days || []).filter((x) => x !== n) })} />
                  {d}
                </label>
              ))}
              <span className="flex-1" />
              <button type="button" className={btn} onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
              <button type="button" className={btn} onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move down">↓</button>
              <button type="button" className={btn} onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => onChange([...items, { id: `i-${Date.now().toString(36)}`, section: items[items.length - 1]?.section || 'Daily', text: '' }])}>Add task</button>
        <span className="flex-1" />
        <button type="button" className={btn} onClick={onReset}>Reset to starting list</button>
        <button type="button" className={btn} onClick={onCancel}>Cancel</button>
        <button type="button" className={btnPrimary} onClick={onSave}>Save list</button>
      </div>
    </div>
  )
}
