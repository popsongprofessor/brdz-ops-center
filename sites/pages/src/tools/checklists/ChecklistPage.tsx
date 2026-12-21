import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { STATIONS, STATION_IDS } from '../../config/stations'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, Note } from '../../components/ui'
import { clock, localMinutes, longDate, todayIn } from '../../lib/time'
import { NotFoundPage } from '../../pages/ComingSoonPage'
import { checkOwnerPin, clearDone, forgetOwnerPin, loadChecklist, ownerPin, rememberName, saveList, savedName, setDone, type Scope } from './api'
import {
  checklistDef, cleanList, DAY_SHORT, DEFAULT_LISTS, doneFor, dueDate, dueLabel, EVERY_LABEL, everyOf, itemsFor, itemState, PERIOD_WORD,
  periodStart, sections, SHARED_TZ, standing, summary, tickKey, ticksOf, timesOf,
  type ChecklistItem, type Done, type Every, type ItemState, type ListId,
} from './lists'

/* One checklist page per role (Checklists category). Each tick records who, when, and an optional write-up.
   The Dispatcher list follows the site's DII4 / DII5 toggle; the role lists cover both stations.
   A list with a set person (Ops Manager = Orlando) has no name box. */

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

/** "Mon 12/21, 9:05 AM" in the list's time zone. */
function whenLabel(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms))
}

/** [0,1,2,3,4] -> "Sun to Thu"; other sets -> "Mon, Wed". */
function daysLabel(days: number[]): string {
  const d = [...days].sort((a, b) => a - b)
  const run = d.length > 2 && d.every((v, i) => i === 0 || v === d[i - 1]! + 1)
  return run ? `${DAY_SHORT[d[0]!]} to ${DAY_SHORT[d[d.length - 1]!]}` : d.map((x) => DAY_SHORT[x]).join(', ')
}

/** "Sat 12/26" for a YYYY-MM-DD date. */
function dayShort(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'numeric', day: 'numeric' }).format(new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12)))
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n, 12)).toISOString().slice(0, 10)
}

/** Wall-clock "YYYY-MM-DDTHH:MM" in tz -> epoch ms (for the "completed" date/time box). */
function wallToMs(value: string, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!m) return null
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!)
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asTz = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
  return guess - (asTz - guess)
}

function msToWall(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

interface ListData { items: ChecklistItem[]; custom: boolean; done: Record<string, Record<string, Done>>; shared: boolean }

/* KV listings can lag a write by up to a minute, so ticks made here are laid over fresh loads for 2 minutes. */
const RECENT_MS = 120_000
type Recent = Map<string, { period: string; key: string; rec: Done | null; t: number }>

/** Loads a list and the ticks of every period its tasks use (the day, its week, month and quarter). */
function useList(station: Scope, date: string, list: ListId, tick: number, enabled = true) {
  const [data, setData] = useState<ListData | null>(null)
  const [error, setError] = useState('')
  const recent = useRef<Recent>(new Map())
  const reload = useCallback(async () => {
    if (!enabled) return
    try {
      const got = await loadChecklist(station, date, list)
      const items = got.items || DEFAULT_LISTS[list]
      const periods = [...new Set(itemsFor(items, date).map((it) => periodStart(date, everyOf(it))))].filter((d) => d !== date)
      const more = await Promise.all(periods.map((d) => loadChecklist(station, d, list)))
      const done: Record<string, Record<string, Done>> = { [date]: { ...got.done } }
      periods.forEach((d, i) => { done[d] = { ...more[i]!.done } })
      const now = Date.now()
      for (const [k, r] of recent.current) {
        if (now - r.t > RECENT_MS) { recent.current.delete(k); continue }
        const bucket = (done[r.period] ||= {})
        if (r.rec) bucket[r.key] = r.rec
        else delete bucket[r.key]
      }
      setData({ items, custom: !!got.items, done, shared: got.shared })
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [station, date, list, enabled])
  useEffect(() => { void reload() }, [reload, tick])

  /** Show a tick (rec) or an untick (null) right away, and keep showing it while KV catches up. */
  const patch = useCallback((period: string, key: string, rec: Done | null) => {
    recent.current.set(`${station}|${list}|${period}|${key}`, { period, key, rec, t: Date.now() })
    setData((d) => {
      if (!d) return d
      const next = { ...(d.done[period] || {}) }
      if (rec) next[key] = rec
      else delete next[key]
      return { ...d, done: { ...d.done, [period]: next } }
    })
  }, [station, list])
  return { data, error, reload, patch }
}

/** The box that opens when a task is ticked: optional write-up, and for non-daily tasks when it was done. */
function TickPanel({ item, tz, initial, onSave, onCancel, busy }: {
  item: ChecklistItem
  tz: string
  initial?: Done
  onSave: (note: string, at: number | undefined) => void
  onCancel: () => void
  busy: boolean
}) {
  const daily = everyOf(item) === 'day'
  const [note, setNote] = useState(initial?.note || '')
  const [when, setWhen] = useState(() => msToWall(initial?.at || Date.now(), tz))
  const max = msToWall(Date.now(), tz)
  return (
    <form
      className="mt-2 rounded-lg border border-[var(--br-line)] bg-[var(--br-bg)] p-3"
      onSubmit={(e) => { e.preventDefault(); onSave(note, daily && !initial ? undefined : wallToMs(when, tz) ?? undefined) }}
    >
      <label className="block text-sm font-bold" htmlFor={`note-${item.id}`}>Write-up <span className="font-normal text-[var(--br-muted)]">(optional)</span></label>
      <textarea id={`note-${item.id}`} className="mt-1 w-full rounded-lg border border-[var(--br-line)] bg-white px-2 py-1.5 text-sm" rows={2} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was done, anything to follow up" autoFocus />
      {!daily || initial ? (
        <label className="mt-2 block text-sm font-bold">
          Completed
          <input type="datetime-local" className="ml-2 rounded-lg border border-[var(--br-line)] bg-white px-2 py-1 font-normal" value={when} max={max} onChange={(e) => setWhen(e.target.value)} aria-label="Completed date and time" />
        </label>
      ) : null}
      <div className="mt-2 flex gap-2">
        <button type="submit" className={btnPrimary} disabled={busy}>{initial ? 'Save' : 'Mark done'}</button>
        <button type="button" className={btn} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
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

  const [typedName, setTypedName] = useState(savedName)
  const [busy, setBusy] = useState('')
  /** Which task's tick box is open: "<id>" for a new tick, "<id>|<key>" to change a saved one. */
  const [open, setOpen] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<ChecklistItem[] | null>(null)
  const [saveError, setSaveError] = useState('')
  const [askPin, setAskPin] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState('')
  useEffect(() => { setEditing(null); setSaveError(''); setOpen(''); setErrors({}) }, [list, scope])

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

  const name = def.person || typedName.trim()
  const items = main.data ? itemsFor(main.data.items, date) : []
  const duties = main.data ? standing(main.data.items) : []
  const byPeriod = main.data?.done || {}
  const sum = summary(items, byPeriod, date, today, nowMinutes)
  const where = def.perStation ? ctxStation : 'both stations'
  const setItemError = (id: string, msg: string) => setErrors((e) => ({ ...e, [id]: msg }))

  /** Save a tick (new, or a change to a saved one) with its write-up and time. */
  async function saveTick(item: ChecklistItem, key: string | null, note: string, at: number | undefined) {
    if (!main.data) return
    if (!name) { setItemError(item.id, 'Type your name at the top first, so the check-off shows who did it.'); return }
    const every = everyOf(item)
    // Non-daily ticks file under the period of the day they were done; daily ones under the day shown.
    const period = every === 'day' ? date : periodStart(at ? todayIn(tz, at) : date, every)
    const have = byPeriod[period] || {}
    let k = key
    if (!k) {
      for (let i = 1; i <= timesOf(item); i++) if (!have[tickKey(item.id, i)]) { k = tickKey(item.id, i); break }
      if (!k) { setItemError(item.id, `Already logged ${timesOf(item)} times ${PERIOD_WORD[every]}.`); return }
    }
    setItemError(item.id, '')
    setBusy(item.id)
    try {
      if (!def!.person) rememberName(name)
      const rec = await setDone(scope, period, list, k, name, main.data.shared, { note, at })
      if (rec) main.patch(period, k, rec)
      setOpen('')
    } catch (err) {
      setItemError(item.id, `Didn't save: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy('')
    }
  }

  async function removeTick(item: ChecklistItem, period: string, key: string) {
    if (!main.data) return
    setItemError(item.id, '')
    setBusy(item.id)
    try {
      await clearDone(scope, period, list, key, main.data.shared)
      main.patch(period, key, null)
      setOpen('')
    } catch (err) {
      setItemError(item.id, `Didn't save: ${err instanceof Error ? err.message : String(err)}`)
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
      const msg = err instanceof Error ? err.message : String(err)
      if (/owner PIN/i.test(msg)) { forgetOwnerPin(); setEditing(null) }
      setSaveError(`Didn't save the list: ${msg}`)
    }
  }

  function startEdit() {
    if (!main.data) return
    if (!ownerPin()) { setAskPin(true); return }
    setEditing(main.data.items.map((it) => ({ ...it })))
  }

  async function unlock() {
    setPinError('')
    const why = await checkOwnerPin(pinInput)
    if (why) { setPinError(why); return }
    setPinInput('')
    setAskPin(false)
    if (main.data) setEditing(main.data.items.map((it) => ({ ...it })))
  }

  function renderItem(item: ChecklistItem) {
    const every = everyOf(item)
    const period = periodStart(date, every)
    const mine = doneFor(item, date, byPeriod)
    const total = timesOf(item)
    const counted = total > 1
    const logs: { key: string; rec: Done }[] = []
    for (let n = 1; n <= total; n++) { const k = tickKey(item.id, n); if (mine[k]) logs.push({ key: k, rec: mine[k]! }) }
    logs.sort((a, b) => a.rec.at - b.rec.at)
    const state = itemState(item, mine, date, today, nowMinutes)
    const chip = STATE_CHIP[state]
    const isOpen = open === item.id
    const doneNow = ticksOf(item, mine).length >= total
    const due = every === 'day'
      ? (item.due ? `By ${dueLabel(item.due)}` : 'Any time')
      : `${EVERY_LABEL[every]} · due ${dayShort(dueDate(item, date))}`
    const stamp = (rec: Done) => (every === 'day' ? clock(rec.at, tz) : whenLabel(rec.at, tz))
    return (
      <li key={item.id} className="flex items-start gap-3 px-4 py-3">
        {counted ? (
          <span className={`mt-0.5 inline-flex min-w-12 shrink-0 justify-center rounded-full px-2 py-0.5 text-sm font-extrabold ${doneNow ? 'bg-[var(--br-good-bg)] text-[var(--br-good)]' : 'bg-[#F3F4F6] text-[var(--br-ink)]'}`} aria-label={`${logs.length} of ${total} logged`}>{logs.length}/{total}</span>
        ) : (
          <input
            id={`ck-${item.id}`}
            type="checkbox"
            className="mt-1 size-5 shrink-0 accent-[var(--br-red)]"
            checked={logs.length > 0}
            disabled={busy === item.id}
            onChange={() => {
              if (logs.length) void removeTick(item, period, logs[0]!.key)
              else setOpen(isOpen ? '' : item.id)
            }}
          />
        )}
        <div className="min-w-0 flex-1">
          <label htmlFor={counted ? undefined : `ck-${item.id}`} className={`cursor-pointer font-semibold ${doneNow ? 'text-[var(--br-muted)] line-through' : ''}`}>{item.text}</label>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--br-muted)]">
            <span>{due}{counted ? ` · ${logs.length} of ${total} done ${PERIOD_WORD[every]}` : ''}</span>
            {every === 'day' && item.days?.length ? <span>· {daysLabel(item.days)}</span> : null}
            {chip.label ? <span className={`rounded-full px-2 py-px text-xs font-bold ${chip.cls}`}>{state === 'soon' && every !== 'day' ? 'Due today' : chip.label}</span> : null}
            {!counted && logs[0] ? <span>Done {stamp(logs[0].rec)}{def!.person ? '' : ` by ${logs[0].rec.by}`}</span> : null}
            {item.link ? <Link to={item.link} className="font-semibold text-[var(--br-red)] no-underline">Open tool</Link> : null}
          </div>
          {logs.length ? (
            <ul className="mt-1 space-y-0.5 text-[13px]">
              {logs.map((l, i) => (
                <li key={l.key}>
                  {counted ? <span className="font-semibold">{i + 1}. {stamp(l.rec)}{def!.person ? '' : ` · ${l.rec.by}`}</span> : null}
                  {l.rec.note ? <span className="whitespace-pre-wrap text-[var(--br-ink)]">{counted ? ' · ' : ''}{l.rec.note}</span> : null}
                  {' '}
                  <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[var(--br-red)]" onClick={() => setOpen(open === `${item.id}|${l.key}` ? '' : `${item.id}|${l.key}`)}>
                    {l.rec.note ? 'Edit' : 'Add write-up'}
                  </button>
                  {counted ? <> · <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[var(--br-muted)]" onClick={() => void removeTick(item, period, l.key)}>Remove</button></> : null}
                  {open === `${item.id}|${l.key}` ? (
                    <TickPanel item={item} tz={tz} initial={l.rec} busy={busy === item.id} onCancel={() => setOpen('')} onSave={(note, at) => void saveTick(item, l.key, note, at ?? l.rec.at)} />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {counted && !doneNow && !isOpen ? (
            <button type="button" className={`${btn} mt-1.5 !py-1 text-[13px]`} onClick={() => setOpen(item.id)}>Log one</button>
          ) : null}
          {isOpen ? <TickPanel item={item} tz={tz} busy={busy === item.id} onCancel={() => setOpen('')} onSave={(note, at) => void saveTick(item, null, note, at)} /> : null}
          {errors[item.id] ? <div className="mt-1 text-[13px] font-semibold text-[var(--br-bad)]" role="alert">{errors[item.id]}</div> : null}
        </div>
      </li>
    )
  }

  // Daily tasks in the Ongoing section (the "looked over today" tick) show inside the Ongoing box, beside its heading.
  const ongoingTicks = items.filter((it) => it.section.toLowerCase() === 'ongoing')
  const ongoing = duties.length || ongoingTicks.length ? (
    <section key="__ongoing" className="mb-5">
      <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--br-muted)]">Ongoing</h3>
      <div className="rounded-[14px] border border-[var(--br-line)] bg-white">
        {ongoingTicks.length ? <ul className="divide-y divide-[var(--br-line)] border-b border-[var(--br-line)]">{ongoingTicks.map(renderItem)}</ul> : null}
        {duties.length ? (
          <ul className="list-disc py-3 pr-4 pl-9 text-sm">
            {duties.map((d) => <li key={d.id} className="py-0.5">{d.text}{d.link ? <> · <Link to={d.link} className="font-semibold text-[var(--br-red)] no-underline">Open tool</Link></> : null}</li>)}
          </ul>
        ) : null}
      </div>
    </section>
  ) : null
  const groups = sections(items.filter((it) => it.section.toLowerCase() !== 'ongoing'))

  return (
    <>
      {crumbs}
      <h2 className="text-[22px] font-extrabold">{def.name}{def.perStation ? ` · ${ctxStation}` : ''}</h2>
      <p className="mb-4 max-w-3xl text-[var(--br-muted)]">Tick each task when it's done and add a write-up if you like. Times are {def.perStation ? `${ctxStation} local` : 'Eastern'} ({zone}).</p>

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
        {def.person ? (
          <div className="text-lg font-extrabold">Welcome, {def.person}</div>
        ) : (
          <label className="text-sm font-bold">
            Your name
            <input className="ml-2 rounded-lg border border-[var(--br-line)] px-2 py-1.5 font-normal" value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder="First and last" maxLength={40} />
          </label>
        )}
        {main.data ? (
          <div className="text-sm font-bold" role="status">
            {longDate(date)}: {sum.complete} of {sum.total} done{sum.late ? <span className="text-[var(--br-bad)]"> · {sum.late} late</span> : null}
          </div>
        ) : null}
      </div>

      {main.data && !main.data.shared ? <Note kind="warn">Shared saving isn't switched on yet, so ticks and list changes save on this device only.</Note> : null}
      {main.error ? <Note kind="bad">Couldn't load the checklist: {main.error}</Note> : null}
      {saveError ? <Note kind="bad">{saveError}</Note> : null}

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
          {groups.map((group) => (
            <section key={group.name} className="mb-5">
              <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--br-muted)]">{group.name}</h3>
              <ul className="divide-y divide-[var(--br-line)] rounded-[14px] border border-[var(--br-line)] bg-white">
                {group.items.map(renderItem)}
              </ul>
            </section>
          ))}
          {ongoing}
          {askPin ? (
            <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void unlock() }}>
              <label className="text-sm font-bold" htmlFor="owner-pin">Owner PIN</label>
              <input id="owner-pin" type="password" autoComplete="off" inputMode="numeric" className="rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={pinInput} onChange={(e) => setPinInput(e.target.value)} autoFocus />
              <button type="submit" className={btnPrimary} disabled={!pinInput}>Unlock editing</button>
              <button type="button" className={btn} onClick={() => { setAskPin(false); setPinError('') }}>Cancel</button>
              {pinError ? <span className="text-sm font-semibold text-[var(--br-bad)]">{pinError}</span> : null}
            </form>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btn} onClick={startEdit}>Edit list</button>
            <span className="text-sm text-[var(--br-muted)]">{main.data.custom ? 'Edited list.' : 'Starting list.'} Only the owner can change it (owner PIN). Changes apply to {where} from now on.</span>
          </div>
        </>
      ) : (
        <Note>Loading…</Note>
      )}
    </>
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
      <Note>Each task has a section, how often it's due, how many times (like 21 shoutouts a week), the tool it opens and, for daily tasks, a done-by time and the days it applies (none ticked = every day). Weekly tasks are due Saturday, monthly ones on the last day (or the due day you set), quarterly ones on the quarter's last day. Ongoing tasks are listed without a tick box.</Note>
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.id} className="rounded-[14px] border border-[var(--br-line)] bg-white p-3" aria-label={`Task ${i + 1}`}>
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${input} w-32`} value={it.section} onChange={(e) => set(i, { section: e.target.value })} aria-label="Section" placeholder="Section" />
              <select className={input} value={it.every || 'day'} onChange={(e) => set(i, { every: e.target.value as Every })} aria-label="How often">
                {(Object.keys(EVERY_LABEL) as Every[]).map((k) => <option key={k} value={k}>{EVERY_LABEL[k]}</option>)}
              </select>
              {(it.every || 'day') !== 'asneeded' ? (
                <label className="flex items-center gap-1 text-sm">× <input className={`${input} w-16`} type="number" min={1} max={100} value={it.times || 1} onChange={(e) => set(i, { times: Number(e.target.value) || 1 })} aria-label="Times" /></label>
              ) : null}
              {(it.every || 'day') === 'month' ? (
                <label className="flex items-center gap-1 text-sm">due day <input className={`${input} w-16`} type="number" min={1} max={31} value={it.dueDay || ''} placeholder="last" onChange={(e) => set(i, { dueDay: Number(e.target.value) || undefined })} aria-label="Due day of month" /></label>
              ) : null}
              {(it.every || 'day') === 'day' ? <input className={`${input} w-36`} type="time" value={it.due || ''} onChange={(e) => set(i, { due: e.target.value })} aria-label="Done by" /> : null}
              <input className={`${input} min-w-56 flex-1`} value={it.text} onChange={(e) => set(i, { text: e.target.value })} aria-label="Task" placeholder="Task" />
              <select className={input} value={it.link || ''} onChange={(e) => set(i, { link: e.target.value })} aria-label="Tool">
                <option value="">No tool link</option>
                {TOOL_LINKS.map((t) => <option key={t.to} value={t.to}>{t.name}</option>)}
              </select>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              {(it.every || 'day') === 'day' && DAY_SHORT.map((d, n) => (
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
