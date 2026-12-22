import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { btn, btnPrimary, Crumbs, Note } from '../../components/ui'
import { useStation } from '../../context/StationContext'
import { isStationId, type StationId } from '../../config/stations'
import {
  balanceOf, coverHit, dayText, daysText, effect, fmt, groupEffect, hitPoints, HIT_TYPES, MAX_BALANCE, maybeCovered, pts, reviewReason, setBalance, timeText, typedBalance, uncoverHit,
  type Batch, type Data, type Draft, type Driver, type Hit, type HitType, type Step,
} from './rules'
import { callNotes, driverMessage, trainerMessage } from './messages'
import { useDemoStore, useSharedStore, WHO_KEY, type Store } from './store'

/* Clifford, 2026-12-22. Shared storage and the HR PIN are in store.ts and functions/api/safety.js.
   SafetyDemo is the same page on made-up drivers (preview/safety). */

const today = () => new Date().toLocaleDateString('en-CA')
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const field = 'w-full rounded-lg border border-[var(--br-line)] bg-white px-2.5 py-2 text-sm'
const small = `${btn} !px-3 !py-1.5`
const smallRed = `${btnPrimary} !px-3 !py-1.5`

const Label = ({ text, children }: { text: string; children: ReactNode }) => (
  <label className="block text-[13px] font-semibold text-[var(--br-muted)]">{text}<div className="mt-1 font-normal text-[var(--br-ink)]">{children}</div></label>
)

function CopyButton({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setSaid('Copied') } catch { setSaid('Select the text and copy it') }
    setTimeout(() => setSaid(''), 2000)
  }
  return <button type="button" className={small} onClick={copy}>{said || label}</button>
}

function VideoLink({ hit }: { hit: Hit }) {
  const [told, setTold] = useState(false)
  if (!hit.link) return null
  if (hit.link === '#sample') return (
    <>
      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-sm font-bold text-[var(--br-red)] underline" onClick={() => setTold(true)}>Open in Netradyne</button>
      {told ? <span className="text-[13px] text-[var(--br-muted)]">Sample hit: a real one opens its video here.</span> : null}
    </>
  )
  return <a className="text-sm font-bold text-[var(--br-red)]" href={hit.link} target="_blank" rel="noreferrer">Open in Netradyne</a>
}

interface Ctx { data: Data; patch: (id: string, p: Partial<Hit>) => void; update: (fn: (d: Data) => Data) => void; person: (id?: string) => string }

function Card({ hit, ctx, plain = false, children }: { hit: Hit; ctx: Ctx; plain?: boolean; children?: ReactNode }) {
  const [editing, setEditing] = useState(false)
  const { data, patch, person } = ctx
  const locals = data.drivers.filter((d) => d.station === hit.station && (d.active !== false || d.id === hit.driverId || d.id === hit.trainerId)).sort((a, b) => a.name.localeCompare(b.name))
  const fact = (p: Partial<Hit>) => patch(hit.id, { ...p, ...('type' in p ? { points: undefined, review: undefined } : {}) })
  return (
    <article className={plain ? 'border-t border-[var(--br-line)] pt-3' : 'rounded-[14px] border border-[var(--br-line)] bg-white p-4'} aria-label={`${person(hit.driverId)}, ${HIT_TYPES[hit.type].label}, ${dayText(hit.date)}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          {plain ? null : <h4 className="text-base font-extrabold">{person(hit.driverId)}</h4>}
          <div className="text-sm font-semibold">{HIT_TYPES[hit.type].label}{hit.detail ? <span className="font-normal text-[var(--br-muted)]">, {hit.detail}</span> : null}</div>
          <div className="text-[13px] text-[var(--br-muted)]">{hit.station} · {dayText(hit.date)}, {timeText(hit.time)}{hit.manual ? ' · added by hand' : ''}</div>
          {hit.trainerId ? <div className="text-[13px] font-semibold text-[var(--br-info)]">Trainer in van: {person(hit.trainerId)}</div> : null}
        </div>
        <span className="shrink-0 rounded-full bg-[var(--br-bg)] px-2.5 py-1 text-[13px] font-bold">{hit.type === 'yellow' ? 'Coaching call' : pts(hitPoints(hit))}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <VideoLink hit={hit} />
        <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-[var(--br-muted)] underline" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit driver, trainer, type'}</button>
      </div>
      {editing ? (
        <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-[10px] bg-[var(--br-bg)] p-3">
          <Label text="Driver"><select className={field} value={hit.driverId} onChange={(e) => fact({ driverId: e.target.value, ...(e.target.value === hit.trainerId ? { trainerId: undefined } : {}) })}>{locals.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Label>
          <Label text="Trainer in van"><select className={field} value={hit.trainerId || ''} onChange={(e) => fact({ trainerId: e.target.value || undefined })}><option value="">None</option>{locals.filter((d) => d.id !== hit.driverId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Label>
          <Label text="Type"><select className={field} value={hit.type} onChange={(e) => fact({ type: e.target.value as HitType })}>{Object.entries(HIT_TYPES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}</select></Label>
          <Label text="Points"><input className={field} type="number" step="0.25" min="0" disabled={hit.type === 'yellow'} value={hitPoints(hit)} onChange={(e) => fact({ points: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} /></Label>
        </div>
      ) : null}
      {children}
    </article>
  )
}

/** A typed balance may already include an older hit; confirming it again would count it twice. */
function TypedNote({ hit, data }: { hit: Hit; data: Data }) {
  const s = typedBalance(data, hit.driverId)
  if (!s || !maybeCovered(data, hit)) return null
  return <p className="mt-2 text-[13px] text-[var(--br-muted)]">Balance {fmt(s.balance)} was typed on {dayText(s.date)}{s.lastHit ? `, last hit ${dayText(s.lastHit)}` : ''}. If it includes this hit, press Already in balance.</p>
}

/** Excuse = let the hit go without disputing it. It leaves the list, gives no points and stays in the archive. */
function Excuse({ hit, ctx }: { hit: Hit; ctx: Ctx }) {
  const [open, setOpen] = useState(false)
  const [why, setWhy] = useState('')
  if (!open) return <button type="button" className={small} onClick={() => setOpen(true)}>Excuse</button>
  return (
    <form className="mt-1 grid w-full gap-2 rounded-[10px] bg-[var(--br-bg)] p-3" onSubmit={(e) => { e.preventDefault(); ctx.patch(hit.id, { status: 'archived', outcome: 'excused', excuse: why.trim() || undefined, closedOn: today() }) }}>
      <Label text="Why? (optional)"><input className={field} autoFocus value={why} onChange={(e) => setWhy(e.target.value)} /></Label>
      <div className="flex gap-2"><button type="submit" className={smallRed}>Excuse, no points</button><button type="button" className={small} onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  )
}

/** Each hit's own downgrade, in the order they count. */
function Steps({ hits, steps }: { hits: Hit[]; steps: Step[] }) {
  if (steps.length < 2) return null
  return (
    <ol className="grid gap-1 text-sm">{steps.map((s) => { const h = hits.find((x) => x.id === s.id)!; return (
      <li key={s.id} className="flex flex-wrap justify-between gap-x-3 px-3"><span>{HIT_TYPES[h.type].label}, {dayText(h.date)}</span><span>+{fmt(s.add)}, balance {fmt(s.before)} → {fmt(s.after)}, {s.shifts ? daysText(s.shifts) : 'no days off'}</span></li>
    ) })}</ol>
  )
}

function Effect({ name, e, deferred }: { name: string; e: { add: number; before: number; after: number; shifts: number }; deferred?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-[10px] bg-[var(--br-bg)] px-3 py-2 text-sm">
      <span className="font-semibold">{name}</span>
      <span>+{fmt(e.add)}, balance {fmt(e.before)} → <b>{fmt(e.after)}</b>, <b className={e.shifts ? 'text-[var(--br-bad)]' : 'text-[var(--br-good)]'}>{e.shifts ? `${daysText(e.shifts)}${deferred ? ', deferred' : ''}` : 'no days off'}</b></span>
    </div>
  )
}

function MessageBox({ label, text, onChange }: { label: string; text: string; onChange: (v: string) => void }) {
  return (
    <div className="mt-3">
      <Label text={label}><textarea className={`${field} leading-snug`} rows={Math.min(22, text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 46)), 1))} value={text} onChange={(e) => onChange(e.target.value)} /></Label>
      <div className="mt-1.5"><CopyButton text={text} label="Copy message" /></div>
    </div>
  )
}

function CallCard({ hit, ctx }: { hit: Hit; ctx: Ctx }) {
  return (
    <Card hit={hit} ctx={ctx}>
      <p className="mt-3 rounded-[10px] bg-[var(--br-bg)] p-3 text-sm">{callNotes(ctx.data, hit)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={smallRed} onClick={() => ctx.patch(hit.id, { status: 'archived', outcome: 'coached', sentOn: today(), closedOn: today() })}>Call made</button>
        <button type="button" className={small} onClick={() => ctx.patch(hit.id, { status: 'new' })}>Back to undetermined</button>
        <Excuse hit={hit} ctx={ctx} />
      </div>
    </Card>
  )
}

const WON_DAYS = 14

/** All of one driver's verified hits, sent as one message. */
function DriverCard({ hits, ctx }: { hits: Hit[]; ctx: Ctx }) {
  const { data, patch, update, person } = ctx
  const id = hits[0].driverId, draft: Draft = data.drafts[id] || {}
  const setDraft = (p: Partial<Draft>) => update((d) => ({ ...d, drafts: { ...d.drafts, [id]: { ...d.drafts[id], ...p } } }))
  const needs = hits.find((h) => reviewReason(data, h) && !h.review)
  const unset = hits.some((h) => hitPoints(h) <= 0)
  const wins = data.hits.filter((h) => h.driverId === id && h.outcome === 'dismissed' && !h.mentioned && h.closedOn && (Date.parse(today()) - Date.parse(h.closedOn)) / 86400000 <= WON_DAYS)
  const won = wins.filter((h) => !draft.leaveOut?.includes(h.id))
  const e = groupEffect(data, hits), defer = draft.defer ?? data.deferByDefault
  // An edited text is kept only while the generated one behind it is unchanged, so it can't disagree with the points.
  const shown = (key: string, from: string) => (draft.edits?.[key]?.from === from ? draft.edits[key].to : from)
  const edit = (key: string, from: string) => (to: string) => setDraft({ edits: { ...draft.edits, [key]: { from, to } } })
  const made = needs || unset ? '' : driverMessage(data, hits, { won, defer, shiftNote: draft.shiftNote })
  const trained = needs || unset ? [] : hits.filter((h) => h.trainerId).map((h) => ({ h, e: effect(data, h, h.trainerId), made: trainerMessage(data, h, defer) }))
  const anyDays = e.shifts > 0 || trained.some((t) => t.e.shifts > 0)
  function sent() {
    const batchId = newId(), ids = new Set(hits.map((h) => h.id)), told = new Set(won.map((h) => h.id))
    update((d) => {
      const { [id]: _used, ...drafts } = d.drafts
      return { ...d, drafts, batches: [...d.batches, { id: batchId, driverId: id, sentOn: today(), text: shown('driver', made), trainerTexts: trained.map((t) => shown(t.h.id, t.made)), deferred: defer && anyDays, shiftNote: draft.shiftNote }],
        hits: d.hits.map((h) => (ids.has(h.id) ? { ...h, status: 'assign' as const, batchId, sentOn: today() } : told.has(h.id) ? { ...h, mentioned: true } : h)) }
    })
  }
  const terminate = () => update((d) => ({ ...d, hits: d.hits.map((h) => (hits.some((x) => x.id === h.id) ? { ...h, status: 'archived' as const, outcome: 'terminated' as const, closedOn: today() } : h)) }))
  return (
    <section className="rounded-[14px] border border-[var(--br-line)] bg-white p-4" aria-label={`Downgrade for ${person(id)}`}>
      <h4 className="mb-2 text-base font-extrabold">{person(id)}</h4>
      <div className="grid gap-3">{hits.map((h) => (
        <Card key={h.id} hit={h} ctx={ctx} plain>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={small} onClick={() => patch(h.id, { status: 'new', review: undefined })}>Back to undetermined</button>
            <Excuse hit={h} ctx={ctx} />
          </div>
        </Card>
      ))}</div>
      {needs ? (
        <>
          <div className="mt-3 rounded-[10px] bg-[var(--br-bad-bg)] p-3 text-sm text-[var(--br-bad)]"><b>Formal review needed: {reviewReason(data, needs)}, {dayText(needs.date)}.</b> Record the decision before a message goes out.</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={smallRed} onClick={() => patch(needs.id, { review: 'points' })}>Keep driver, give points</button>
            <button type="button" className={small} onClick={terminate}>Terminated</button>
          </div>
        </>
      ) : unset ? <p className="mt-3 text-sm font-semibold text-[var(--br-bad)]">Set the points first, under Edit.</p> : (
        <>
          <div className="mt-3 grid gap-1.5">
            <Steps hits={hits} steps={e.steps} />
            <Effect name={hits.length > 1 ? `All ${hits.length} hits` : person(id)} e={e} deferred={defer} />
            {trained.map((t) => <Effect key={t.h.id} name={`${person(t.h.trainerId)} (trainer, 25%)`} e={t.e} deferred={defer} />)}
          </div>
          {wins.map((h) => (
            <label key={h.id} className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={won.includes(h)} onChange={(ev) => setDraft({ leaveOut: ev.target.checked ? draft.leaveOut?.filter((x) => x !== h.id) : [...(draft.leaveOut || []), h.id] })} />Mention the dispute won: {HIT_TYPES[h.type].label.toLowerCase()}, {dayText(h.date)}</label>
          ))}
          {anyDays ? <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={defer} onChange={(ev) => setDraft({ defer: ev.target.checked })} />Defer days off until after the holidays</label> : null}
          {e.shifts && !defer ? <div className="mt-3"><Label text={`Which ${e.shifts === 1 ? 'day' : 'days'}? Added to the message`}><input className={field} placeholder="Example: Sat, Jan 9" value={draft.shiftNote || ''} onChange={(ev) => setDraft({ shiftNote: ev.target.value })} /></Label></div> : null}
          <MessageBox label={`Message to ${person(id)}`} text={shown('driver', made)} onChange={edit('driver', made)} />
          {trained.map((t) => <MessageBox key={t.h.id} label={`Message to ${person(t.h.trainerId)} (trainer)`} text={shown(t.h.id, t.made)} onChange={edit(t.h.id, t.made)} />)}
          <div className="mt-3"><button type="button" className={smallRed} onClick={sent}>I sent it</button></div>
        </>
      )}
    </section>
  )
}

/** Points of one sent message, for the driver and any trainers. */
function AssignCard({ hits, ctx }: { hits: Hit[]; ctx: Ctx }) {
  const { data, update, person } = ctx
  const id = hits[0].driverId, batch = data.batches.find((b) => b.id === hits[0].batchId), ids = new Set(hits.map((h) => h.id))
  const e = groupEffect(data, hits), trained = hits.filter((h) => h.trainerId).map((h) => ({ h, e: effect(data, h, h.trainerId) }))
  function confirm() {
    const batchId = hits[0].batchId || newId(), told = new Map(e.steps.map((s) => [s.id, { before: s.before, after: s.after, shifts: s.shifts }]))
    const owed = batch?.deferred ? [{ driverId: id, days: e.shifts }, ...trained.map((t) => ({ driverId: t.h.trainerId!, days: t.e.shifts }))].filter((o) => o.days > 0).map((o) => ({ ...o, id: newId(), batchId, since: today() })) : []
    update((d) => ({ ...d, owed: [...d.owed, ...owed], hits: d.hits.map((h) => (ids.has(h.id) ? { ...h, batchId, status: 'archived' as const, outcome: 'points' as const, closedOn: today(), told: told.get(h.id) } : h)) }))
  }
  const back = () => update((d) => ({ ...d, batches: d.batches.filter((b) => b.id !== batch?.id), hits: d.hits.map((h) => (ids.has(h.id) ? { ...h, status: 'todo' as const, batchId: undefined, sentOn: undefined } : h)) }))
  return (
    <section className="rounded-[14px] border border-[var(--br-line)] bg-white p-4" aria-label={`Points for ${person(id)}`}>
      <h4 className="mb-2 text-base font-extrabold">{person(id)}</h4>
      <div className="grid gap-3">{hits.map((h) => <Card key={h.id} hit={h} ctx={ctx} plain />)}</div>
      <div className="mt-3 grid gap-1.5">
        <Steps hits={hits} steps={e.steps} />
        <Effect name={hits.length > 1 ? `All ${hits.length} hits` : person(id)} e={e} deferred={batch?.deferred} />
        {trained.map((t) => <Effect key={t.h.id} name={`${person(t.h.trainerId)} (trainer, 25%)`} e={t.e} deferred={batch?.deferred} />)}
      </div>
      <p className="mt-2 text-[13px] text-[var(--br-muted)]">Message sent {hits[0].sentOn ? dayText(hits[0].sentOn) : ''}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={smallRed} disabled={hits.some((h) => hitPoints(h) <= 0)} onClick={confirm}>Confirm points</button>
        <button type="button" className={small} onClick={back}>Not sent yet</button>
      </div>
    </section>
  )
}

function Column({ title, hint, hits, empty, top, children }: { title: string; hint: string; hits: number; empty: string; top?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-lg font-extrabold">{title} <span className="text-[var(--br-red)]">{hits}</span></h3>
      <p className="mb-3 text-[13px] text-[var(--br-muted)]">{hint}</p>
      {top}
      <div className="grid gap-3">{hits ? children : <p className="rounded-[14px] border border-dashed border-[var(--br-line)] p-4 text-sm text-[var(--br-muted)]">{empty}</p>}</div>
    </section>
  )
}

function AddHit({ data, station, save, close }: { data: Data; station: StationId; save: (h: Hit, d?: Driver) => void; close: () => void }) {
  const [st, setSt] = useState<StationId>(station)
  const [error, setError] = useState('')
  const [type, setType] = useState<HitType>('speeding')
  const locals = data.drivers.filter((d) => d.station === st && d.active !== false)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), get = (k: string) => String(f.get(k) || '').trim()
    const find = (name: string) => data.drivers.filter((d) => d.station === st).find((d) => d.name.toLowerCase() === name.toLowerCase())
    const name = get('driver'), trainer = get('trainer') ? find(get('trainer')) : undefined
    if (!name) return setError('Type the driver’s name.')
    if (get('trainer') && !trainer) return setError('That trainer is not on this station’s list.')
    if (get('link') && !/^https:\/\//i.test(get('link'))) return setError('The link must start with https://')
    let driver = find(name), added: Driver | undefined
    if (!driver) driver = added = { id: newId(), name, station: st }
    if (trainer?.id === driver.id) return setError('The driver and the trainer are the same person.')
    save({ id: newId(), station: st, driverId: driver.id, trainerId: trainer?.id, type, date: get('date'), time: get('time'), detail: get('detail') || undefined, link: get('link') || undefined,
      manual: true, status: get('to') === 'todo' ? 'todo' : 'new', ...(type === 'other' ? { points: Number(get('points')) } : {}) }, added)
  }
  return (
    <form onSubmit={submit} className="mb-5 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <h3 className="mb-3 text-base font-extrabold">Add a hit by hand</h3>
      <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2">
        <Label text="Station"><select className={field} value={st} onChange={(e) => { if (isStationId(e.target.value)) setSt(e.target.value) }}><option>DII4</option><option>DII5</option></select></Label>
        <Label text="Driver"><input className={field} name="driver" list="safety-drivers" autoComplete="off" /></Label>
        <Label text="Trainer in van (optional)"><input className={field} name="trainer" list="safety-drivers" autoComplete="off" /></Label>
        <Label text="Type"><select className={field} value={type} onChange={(e) => setType(e.target.value as HitType)}>{Object.entries(HIT_TYPES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}</select></Label>
        <Label text="Date"><input className={field} type="date" name="date" required max={today()} defaultValue={today()} /></Label>
        <Label text="Time"><input className={field} type="time" name="time" required defaultValue="12:00" /></Label>
        <Label text="Detail (optional)"><input className={field} name="detail" /></Label>
        <Label text="Netradyne link (optional)"><input className={field} name="link" placeholder="https://" /></Label>
        {type === 'other' ? <Label text="Points"><input className={field} type="number" name="points" step="0.25" min="0.25" required defaultValue="1" /></Label> : null}
        <Label text="Put it in"><select className={field} name="to"><option value="new">Undetermined</option><option value="todo">Downgrades (already verified)</option></select></Label>
      </div>
      <datalist id="safety-drivers">{locals.map((d) => <option key={d.id} value={d.name} />)}</datalist>
      {error ? <p className="mt-3 text-sm font-semibold text-[var(--br-bad)]" role="alert">{error}</p> : null}
      <div className="mt-3 flex gap-2"><button type="submit" className={smallRed}>Add hit</button><button type="button" className={small} onClick={close}>Cancel</button></div>
    </form>
  )
}

function Balances({ data, scope, station, update }: { data: Data; scope: string; station: StationId; update: (fn: (d: Data) => Data) => void }) {
  const [editing, setEditing] = useState(false)
  const [typed, setTyped] = useState<Record<string, { balance?: string; lastHit?: string }>>({})
  const [q, setQ] = useState('')
  const rows = data.drivers.filter((d) => (scope === 'BOTH' || d.station === scope) && d.active !== false).map((d) => ({ d, b: balanceOf(data, d.id, today()) }))
    .sort((x, y) => (editing ? 0 : y.b.balance - x.b.balance) || x.d.name.localeCompare(y.d.name))
  const shown = rows.filter(({ d }) => d.name.toLowerCase().includes(q.trim().toLowerCase()))
  const type = (id: string, p: { balance?: string; lastHit?: string }) => setTyped((t) => ({ ...t, [id]: { ...t[id], ...p } }))
  // Only rows that really changed are saved.
  const changed = rows.flatMap(({ d, b }) => {
    const t = typed[d.id]
    if (!t) return []
    const balance = t.balance === undefined || t.balance.trim() === '' || !Number.isFinite(Number(t.balance)) ? b.balance : Math.min(MAX_BALANCE, Number(t.balance)), lastHit = t.lastHit === undefined ? b.lastHit : t.lastHit || undefined
    return balance !== b.balance || lastHit !== b.lastHit ? [{ driverId: d.id, balance, lastHit }] : []
  })
  const stop = () => { setEditing(false); setTyped({}) }
  function save() {
    update((d) => changed.reduce((x, c) => setBalance(x, { ...c, id: newId(), date: today() }), d))
    stop()
  }
  function addDriver(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, name = String(new FormData(form).get('name') || '').trim()
    if (!name || data.drivers.some((d) => d.station === station && d.name.toLowerCase() === name.toLowerCase())) return
    update((d) => ({ ...d, drivers: [...d.drivers, { id: newId(), name, station }] }))
    form.reset()
  }
  const cell = 'border-t border-[var(--br-line)] px-3 py-2.5 text-left align-top'
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {editing ? <><button type="button" className={btnPrimary} disabled={!changed.length} onClick={save}>{changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : 'No changes yet'}</button><button type="button" className={btn} onClick={stop}>Cancel</button></>
          : <button type="button" className={btnPrimary} onClick={() => setEditing(true)}>Update balances</button>}
        <input className={`${field} !w-56`} type="search" aria-label="Find a driver" placeholder="Find a driver" value={q} onChange={(e) => setQ(e.target.value)} />
        {editing ? <form className="flex gap-2" onSubmit={addDriver}><input className={`${field} !w-56`} name="name" aria-label={`New ${station} driver`} placeholder={`Driver not listed? (${station})`} autoComplete="off" /><button type="submit" className={small}>Add driver</button></form> : null}
      </div>
      {editing ? <p className="mb-3 text-[13px] text-[var(--br-muted)]">Type each balance and the date of the last hit, then save them all at once. The date starts the 6 and 12 week clocks.</p> : null}
      <div className="overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
        <table className={`w-full border-collapse text-sm ${editing ? '' : 'min-w-[680px]'}`}>
          <thead><tr className="text-[13px] text-[var(--br-muted)]">{['Driver', 'Balance', 'Last hit', ...(editing ? [] : ['Next change', 'Days off owed'])].map((h) => <th key={h} className="px-3 py-2.5 text-left font-semibold">{h}</th>)}</tr></thead>
          <tbody>{shown.map(({ d, b }) => (
            <tr key={d.id}>
              <td className={cell}><b>{d.name}</b><div className="text-[13px] text-[var(--br-muted)]">{d.station}{d.firstRoute ? ` · new, first route ${dayText(d.firstRoute)}` : ''}</div></td>
              {editing ? (
                <>
                  <td className={cell}><input className={`${field} !w-20`} type="number" step="0.25" max="3" aria-label={`Balance for ${d.name}`} value={typed[d.id]?.balance ?? String(b.balance)} onFocus={(e) => e.target.select()} onChange={(e) => type(d.id, { balance: e.target.value })} /></td>
                  <td className={cell}><input className={`${field} !w-36`} type="date" aria-label={`Last hit for ${d.name}`} max={today()} value={typed[d.id]?.lastHit ?? b.lastHit ?? ''} onChange={(e) => type(d.id, { lastHit: e.target.value })} />{Number(typed[d.id]?.balance ?? b.balance) > 0 && !(typed[d.id]?.lastHit ?? b.lastHit) ? <div className="mt-1 text-[13px] text-[var(--br-bad)]">Without a date it won’t reset.</div> : null}</td>
                </>
              ) : (
                <>
                  <td className={`${cell} text-lg font-extrabold ${b.balance >= 2 ? 'text-[var(--br-bad)]' : b.balance > 0 ? 'text-[var(--br-warn)]' : 'text-[var(--br-good)]'}`}>{fmt(b.balance)}</td>
                  <td className={cell}>{b.lastHit ? dayText(b.lastHit) : 'None on record'}</td>
                  <td className={cell}>{b.next ? <>{fmt(b.next.to)} on {dayText(b.next.date)}<div className="text-[13px] text-[var(--br-muted)]">{b.next.why}</div></> : 'None'}</td>
                  <td className={cell}>{data.owed.filter((o) => o.driverId === d.id && !o.takenOn).map((o) => (
                    <div key={o.id} className="mb-1 flex flex-wrap items-center gap-2"><span><b className="text-[var(--br-bad)]">{o.days}</b> <span className="text-[13px] text-[var(--br-muted)]">deferred {dayText(o.since)}</span></span>
                      <button type="button" className={small} onClick={() => update((x) => ({ ...x, owed: x.owed.map((y) => (y.id === o.id ? { ...y, takenOn: today() } : y)) }))}>Mark taken</button></div>
                  ))}</td>
                </>
              )}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}

const messageOf = (b?: Batch | string) => (b === undefined ? 'Loading' : typeof b === 'string' ? b : [b.text, ...b.trainerTexts.map((t) => `To the trainer:\n${t}`)].join('\n\n'))

const OUTCOME = { points: 'Points given', dismissed: 'Dispute won', excused: 'Excused', coached: 'Coaching call', terminated: 'Terminated' }

function Archive({ hits, ctx, batchText }: { hits: Hit[]; ctx: Ctx; batchText: Store['batch'] }) {
  const [texts, setTexts] = useState<Record<string, Batch | string>>({})
  const [q, setQ] = useState('')
  const [open, setOpen] = useState('')
  const { data, patch, update, person } = ctx
  const shown = hits.filter((h) => `${person(h.driverId)} ${person(h.trainerId)} ${HIT_TYPES[h.type].label} ${OUTCOME[h.outcome || 'points']}`.toLowerCase().includes(q.trim().toLowerCase()))
  // Message texts are not in the main list, so each one is fetched when it is opened.
  async function show(h: Hit) {
    setOpen(open === h.id ? '' : h.id)
    const b = h.batchId
    if (!b || typeof texts[b] === 'object') return
    let got: Batch | string
    try { got = (await batchText(b)) || 'This message is not on record.' } catch (e) { got = `Could not load the message: ${(e as Error).message}` }
    setTexts((t) => ({ ...t, [b]: got }))
  }
  // Points and calls go back one step; a won dispute goes back to the dispute, a termination to the review.
  function reopen(h: Hit) {
    if (h.covered) return update((d) => uncoverHit(d, h.id))
    if (h.outcome !== 'points') return patch(h.id, { status: h.outcome === 'dismissed' ? 'disputed' : h.outcome === 'excused' ? 'new' : 'todo', outcome: undefined, excuse: undefined, mentioned: undefined, review: undefined, closedOn: undefined })
    update((d) => ({ ...d, owed: d.owed.filter((o) => !h.batchId || o.batchId !== h.batchId),
      hits: d.hits.map((x) => (x.id === h.id || (h.batchId && x.batchId === h.batchId) ? { ...x, status: 'assign' as const, outcome: undefined, closedOn: undefined, told: undefined } : x)) }))
  }
  return (
    <>
      <input className={`${field} mb-3 max-w-sm`} type="search" aria-label="Search the archive" placeholder="Search driver or type" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid gap-2">{shown.map((h) => { const batch = data.batches.find((b) => b.id === h.batchId); return (
        <article key={h.id} className="rounded-[14px] border border-[var(--br-line)] bg-white px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><b className="text-base">{person(h.driverId)}</b>{h.trainerId ? <span className="text-[var(--br-muted)]"> with trainer {person(h.trainerId)}</span> : null}
              <div>{HIT_TYPES[h.type].label}, {dayText(h.date)} <span className="text-[var(--br-muted)]">· {h.station}{h.closedOn ? ` · closed ${dayText(h.closedOn)}` : ''}</span></div></div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">{h.covered ? 'Already in balance' : OUTCOME[h.outcome || 'points']}{h.told ? `: +${fmt(hitPoints(h))}, balance ${fmt(h.told.before)} to ${fmt(h.told.after)}, ${h.told.shifts ? `${daysText(h.told.shifts)}${batch?.deferred ? ' (deferred)' : ''}` : 'no days off'}` : ''}{h.excuse ? `: ${h.excuse}` : ''}</span>
              {batch ? <button type="button" className={small} aria-expanded={open === h.id} onClick={() => { void show(h) }}>{open === h.id ? 'Hide message' : 'Show message'}</button> : null}
              <button type="button" className={small} onClick={() => reopen(h)}>Reopen</button>
            </div>
          </div>
          {open === h.id && batch ? <p className="mt-2 max-w-3xl rounded-[10px] bg-[var(--br-bg)] p-3 whitespace-pre-wrap">{messageOf(texts[batch.id])}</p> : null}
        </article>
      ) })}{shown.length ? null : <p className="text-sm text-[var(--br-muted)]">Nothing here yet.</p>}</div>
    </>
  )
}

const RULES = [
  'A balance never goes above 3. Every hit is its own downgrade at the balance it leads to: 1 is one day off, 2 is two, 3 is three. At 0 or below, it is a warning.',
  'With several hits in one message, the smallest counts first and the days add up. Example: balance 1, then speeding and two phone hits, is 2 + 3 + 3 = 8 days off.',
  'A trainer’s 25% share costs a day only when it brings the trainer to a new whole number. The trainee still gets the full points.',
  'New drivers start at −2. If the extra free point is unused after 3 weeks, they move to −1.',
  'The 6 and 12 week clocks run from the day of the hit, not the day the message went out.',
  'Yellow lights lead to a coaching call and do not restart the clock.',
  'A red light, or 3 points in a day, stops at a formal review before any message can go out.',
]

/** HR PIN, checked by the same web app as the other HR tools. */
function SignIn({ store }: { store: Store }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [who] = useState(() => { try { return localStorage.getItem(WHO_KEY) || '' } catch { return '' } })
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try { await store.signIn(String(f.get('who') || '').trim(), String(f.get('pin') || '')) } catch (x) { setError((x as Error).message); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="grid max-w-sm gap-3 rounded-[14px] border border-[var(--br-line)] bg-white p-5">
      <p className="text-sm">{store.error || 'These are HR records. Sign in with the HR PIN.'}</p>
      <Label text="Your name"><input className={field} name="who" required defaultValue={who} autoComplete="name" /></Label>
      <Label text="HR PIN"><input className={field} name="pin" type="password" inputMode="numeric" required autoComplete="current-password" /></Label>
      {error ? <p className="text-sm font-semibold text-[var(--br-bad)]" role="alert">{error}</p> : null}
      <div><button type="submit" className={btnPrimary} disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button></div>
    </form>
  )
}

const Title = () => (
  <>
    <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Human Resources', to: '/hr' }, { label: 'Safety Downgrades' }]} />
    <h2 className="mb-3 text-[22px] font-extrabold">Safety Downgrades</h2>
  </>
)

export function SafetyPage() {
  const store = useSharedStore()
  if (store.state === 'locked') return <><Title /><SignIn store={store} /></>
  if (store.state === 'loading') return <><Title /><p className="text-sm text-[var(--br-muted)]">Loading</p></>
  if (store.state === 'failed') return <><Title /><Note kind="warn">{store.error}</Note><button type="button" className={`${btn} mt-3`} onClick={store.reload}>Try again</button></>
  return <SafetyTool store={store} />
}

export const SafetyDemo = () => <SafetyTool store={useDemoStore(today())} demo />

function SafetyTool({ store, demo = false }: { store: Store; demo?: boolean }) {
  const { scope, concrete } = useStation()
  const { data, update: setData } = store
  const [tab, setTab] = useState<'work' | 'balances' | 'archive'>('work')
  const [adding, setAdding] = useState(false)
  const names = useMemo(() => new Map(data.drivers.map((d) => [d.id, d.name])), [data.drivers])
  const ctx: Ctx = {
    data, update: setData,
    patch: (id, p) => setData((d) => ({ ...d, hits: d.hits.map((h) => (h.id === id ? { ...h, ...p } : h)) })),
    person: (id) => (id && names.get(id)) || '',
  }
  const here = data.hits.filter((h) => scope === 'BOTH' || h.station === scope).sort((a, b) => (`${a.date}${a.time}` < `${b.date}${b.time}` ? -1 : 1))
  const by = (s: Hit['status']) => here.filter((h) => h.status === s)
  const fresh = by('new'), disputed = by('disputed'), todo = by('todo'), assign = by('assign')
  const group = (hs: Hit[], key: (h: Hit) => string) => [...hs.reduce((m, h) => m.set(key(h), [...(m.get(key(h)) || []), h]), new Map<string, Hit[]>()).values()]
  const calls = todo.filter((h) => h.type === 'yellow'), messages = group(todo.filter((h) => h.type !== 'yellow'), (h) => h.driverId), sent = group(assign, (h) => h.batchId || h.id)
  const archive = by('archived').sort((a, b) => ((a.closedOn || a.date) < (b.closedOn || b.date) ? 1 : -1))
  const legit = (h: Hit) => ctx.patch(h.id, { status: 'todo' })
  const TABS = [['work', `Work list (${fresh.length + disputed.length + todo.length + assign.length})`], ['balances', 'Point balances'], ['archive', `Archive (${archive.length})`]] as const
  return (
    <>
      <Title />
      {demo ? <Note kind="warn">Draft with made-up drivers. What you do here saves only in this browser, and no one gets a message.</Note> : null}
      {store.error ? <div role="alert" className="flex flex-wrap items-center gap-3"><Note kind="warn">{store.error}</Note><button type="button" className={small} onClick={store.reload}>Try again</button></div> : null}
      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="View">
          {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? btnPrimary : btn} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => { setTab('work'); setAdding(true) }}>Add a hit</button>
          {demo ? <button type="button" className={btn} onClick={store.reload}>Reset sample</button> : <span className="self-center text-[13px] text-[var(--br-muted)]" role="status">{store.saving ? 'Saving' : `Saved. Signed in as ${store.who}`}</span>}
        </div>
      </div>
      {tab === 'work' ? (
        <>
          {adding ? <AddHit data={data} station={concrete} close={() => setAdding(false)} save={(h, d) => { setData((x) => ({ ...x, drivers: d ? [...x.drivers, d] : x.drivers, hits: [...x.hits, h] })); setAdding(false) }} /> : null}
          <div className="grid grid-cols-3 items-start gap-6 max-lg:grid-cols-1">
            <div className="grid gap-6">
              <Column title="Undetermined" hint="Watch the video, then decide." hits={fresh.length} empty="No new hits to check.">
                {fresh.map((h) => (
                  <Card key={h.id} hit={h} ctx={ctx}>
                    <TypedNote hit={h} data={data} />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={smallRed} onClick={() => legit(h)}>Legitimate</button>
                      {maybeCovered(data, h) ? <button type="button" className={small} onClick={() => setData((d) => coverHit(d, h.id, today()))}>Already in balance</button> : null}
                      <button type="button" className={small} onClick={() => ctx.patch(h.id, { status: 'disputed' })}>Dispute</button>
                      <Excuse hit={h} ctx={ctx} />
                    </div>
                  </Card>
                ))}
              </Column>
              <Column title="Disputed" hint="File the dispute in Netradyne, then record the answer." hits={disputed.length} empty="No open disputes.">
                {disputed.map((h) => (
                  <Card key={h.id} hit={h} ctx={ctx}>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={smallRed} onClick={() => ctx.patch(h.id, { status: 'archived', outcome: 'dismissed', closedOn: today() })}>Dispute won</button>
                      <button type="button" className={small} onClick={() => legit(h)}>Dispute lost</button>
                      <button type="button" className={small} onClick={() => ctx.patch(h.id, { status: 'new' })}>Back to undetermined</button>
                      <Excuse hit={h} ctx={ctx} />
                    </div>
                  </Card>
                ))}
              </Column>
            </div>
            <Column title="Downgrades" hint="One message per driver. Copy it, send it yourself, then mark it sent." hits={messages.length + calls.length} empty="No downgrades waiting."
              top={<div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={data.deferByDefault} onChange={(e) => setData((d) => ({ ...d, deferByDefault: e.target.checked }))} />Peak: defer days off</label>
                <label className="flex items-center gap-2">Signed by<input className={`${field} !w-28`} value={data.sender} onChange={(e) => setData((d) => ({ ...d, sender: e.target.value }))} /></label>
              </div>}>
              {messages.map((hs) => <DriverCard key={hs[0].driverId} hits={hs} ctx={ctx} />)}
              {calls.map((h) => <CallCard key={h.id} hit={h} ctx={ctx} />)}
            </Column>
            <Column title="Assign points" hint="Confirm who gets the points. Balances change here." hits={sent.length} empty="No points waiting.">{sent.map((hs) => <AssignCard key={hs[0].batchId || hs[0].id} hits={hs} ctx={ctx} />)}</Column>
          </div>
        </>
      ) : tab === 'balances' ? <Balances data={data} scope={scope} station={concrete} update={setData} /> : <Archive hits={archive} ctx={ctx} batchText={store.batch} />}
      <details className="mt-8 max-w-3xl text-sm">
        <summary className="cursor-pointer font-bold">How the points and days are counted</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">{RULES.map((r) => <li key={r}>{r}</li>)}</ul>
      </details>
    </>
  )
}
