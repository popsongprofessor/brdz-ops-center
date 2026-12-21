import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { STATIONS, STATION_IDS, type StationId } from '../../config/stations'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, Note } from '../../components/ui'
import { clock, localMinutes, longDate, todayIn } from '../../lib/time'
import { NotFoundPage } from '../../pages/ComingSoonPage'
import { checkOwnerPin, clearDone, forgetOwnerPin, loadChecklist, ownerPin, rememberName, saveList, savedName, setDone, type Scope } from './api'
import {
  checklistDef, cleanList, DAY_SHORT, DEFAULT_LISTS, doneFor, dueLabel, EVERY_LABEL, everyOf, itemsFor, itemState, PERIOD_WORD,
  periodStart, sections, SHARED_TZ, standing, summary, tickKey, ticksOf, timesOf,
  type ChecklistItem, type Done, type Every, type ItemState, type ListId,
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

/** "Mon 12/21, 9:05 AM" in the list's time zone: which day a weekly or counted task was logged. */
function whenLabel(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms))
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n, 12)).toISOString().slice(0, 10)
}

interface ListData { items: ChecklistItem[]; custom: boolean; done: Record<string, Record<string, Done>>; shared: boolean }

/** Loads a list and the ticks of every period its tasks use (the day, its week, month and quarter). */
function useList(station: Scope, date: string, list: ListId, tick: number, enabled = true) {
  const [data, setData] = useState<ListData | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    if (!enabled) return
    try {
      const got = await loadChecklist(station, date, list)
      const items = got.items || DEFAULT_LISTS[list]
      const periods = [...new Set(itemsFor(items, date).map((it) => periodStart(date, everyOf(it))))].filter((d) => d !== date)
      const more = await Promise.all(periods.map((d) => loadChecklist(station, d, list)))
      const done: Record<string, Record<string, Done>> = { [date]: got.done }
      periods.forEach((d, i) => { done[d] = more[i]!.done })
      setData({ items, custom: !!got.items, done, shared: got.shared })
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
  const [askPin, setAskPin] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState('')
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
  const duties = main.data ? standing(main.data.items) : []
  const byPeriod = main.data?.done || {}
  const sum = summary(items, byPeriod, date, today, nowMinutes)
  const where = def.perStation ? ctxStation : 'both stations'

  function patchDone(period: string, key: string, rec: Done | null) {
    main.setData((d) => {
      if (!d) return d
      const next = { ...(d.done[period] || {}) }
      if (rec) next[key] = rec
      else delete next[key]
      return { ...d, done: { ...d.done, [period]: next } }
    })
  }

  /** add = true ticks (or logs one more), false unticks (or takes the last one back). */
  async function tickItem(item: ChecklistItem, add: boolean) {
    if (!main.data) return
    const who = name.trim()
    if (add && !who) { setSaveError('Type your name first, so the check-off shows who did it.'); return }
    const period = periodStart(date, everyOf(item))
    const have = byPeriod[period] || {}
    const total = timesOf(item)
    let n = 0
    if (add) { for (let i = 1; i <= total; i++) if (!have[tickKey(item.id, i)]) { n = i; break } }
    else { for (let i = total; i >= 1; i--) if (have[tickKey(item.id, i)]) { n = i; break } }
    if (!n) return
    const key = tickKey(item.id, n)
    setSaveError('')
    setBusy(item.id)
    try {
      if (!add) {
        await clearDone(scope, period, list, key, main.data.shared)
        patchDone(period, key, null)
      } else {
        rememberName(who)
        const rec = await setDone(scope, period, list, key, who, main.data.shared)
        if (rec) patchDone(period, key, rec)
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
      const msg = err instanceof Error ? err.message : String(err)
      if (/owner PIN/i.test(msg)) { forgetOwnerPin(); setEditing(null) }
      setSaveError(`Didn't save the list: ${msg}`)
    }
  }

  async function startEdit() {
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
                  const mine = doneFor(item, date, byPeriod)
                  const ticks = ticksOf(item, mine)
                  const total = timesOf(item)
                  const every = everyOf(item)
                  const state = itemState(item, mine, date, today, nowMinutes)
                  const chip = STATE_CHIP[state]
                  const last = ticks[ticks.length - 1]
                  const counted = total > 1
                  return (
                    <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                      {counted ? (
                        <div className="mt-0.5 flex shrink-0 items-center gap-1">
                          <button type="button" className={`${btn} !px-2 !py-0.5`} aria-label={`Take one back: ${item.text}`} disabled={busy === item.id || !ticks.length} onClick={() => void tickItem(item, false)}>−</button>
                          <button type="button" className={`${btnPrimary} !px-2 !py-0.5`} aria-label={`Log one: ${item.text}`} disabled={busy === item.id || ticks.length >= total} onClick={() => void tickItem(item, true)}>+1</button>
                        </div>
                      ) : (
                        <input
                          id={`ck-${item.id}`}
                          type="checkbox"
                          className="mt-1 size-5 shrink-0 accent-[var(--br-red)]"
                          checked={ticks.length > 0}
                          disabled={busy === item.id}
                          onChange={() => void tickItem(item, ticks.length === 0)}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <label htmlFor={counted ? undefined : `ck-${item.id}`} className={`cursor-pointer font-semibold ${state === 'done' ? 'text-[var(--br-muted)] line-through' : ''}`}>{item.text}</label>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--br-muted)]">
                          <span>{every !== 'day' ? `${EVERY_LABEL[every]}${counted ? `: ${ticks.length} of ${total} ${PERIOD_WORD[every]}` : ''}` : `${counted ? `${ticks.length} of ${total} · ` : ''}${item.due ? `By ${dueLabel(item.due)}` : 'Any time'}`}</span>
                          {every === 'day' && item.days?.length ? <span>· {item.days.map((d) => DAY_SHORT[d]).join(', ')}</span> : null}
                          {chip.label ? <span className={`rounded-full px-2 py-px text-xs font-bold ${chip.cls}`}>{chip.label}</span> : null}
                          {last && !counted ? <span>{last.by}, {every === 'day' ? clock(last.at, tz) : whenLabel(last.at, tz)}{last.note ? ` · ${last.note}` : ''}</span> : null}
                          {counted && ticks.length ? <span>Logged: {[...ticks].sort((x, y) => x.at - y.at).map((t) => `${every === 'day' ? clock(t.at, tz) : whenLabel(t.at, tz)} (${t.by})`).join(', ')}</span> : null}
                          {item.link ? <Link to={item.link} className="font-semibold text-[var(--br-red)] no-underline">Open tool</Link> : null}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {duties.length ? (
            <section className="mb-5">
              <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--br-muted)]">As needed</h3>
              <ul className="list-disc rounded-[14px] border border-[var(--br-line)] bg-white py-3 pr-4 pl-9 text-sm">
                {duties.map((d) => <li key={d.id} className="py-0.5">{d.text}{d.link ? <> · <Link to={d.link} className="font-semibold text-[var(--br-red)] no-underline">Open tool</Link></> : null}</li>)}
              </ul>
            </section>
          ) : null}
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
            <button type="button" className={btn} onClick={() => void startEdit()}>Edit list</button>
            <span className="text-sm text-[var(--br-muted)]">{main.data.custom ? 'Edited list.' : 'Starting list.'} Only the owner can change it (owner PIN). Changes apply to {where} from now on.</span>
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
  const byPeriod = data?.done || {}
  const sum = summary(items, byPeriod, today, today, nowMinutes)
  const late = items.filter((it) => itemState(it, doneFor(it, today, byPeriod), today, today, nowMinutes) === 'late')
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
      <Note>Each task has a section, how often it's due, how many times (like 21 shoutouts a week), the tool it opens and, for daily tasks, a done-by time and the days it applies (none ticked = every day). As-needed tasks are listed without a tick box.</Note>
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
