import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { btn, btnPrimary, Crumbs, Note } from '../../components/ui'
import { useStation } from '../../context/StationContext'
import { isStationId, type StationId } from '../../config/stations'
import {
  balanceOf, dayText, driverMessage, effect, fmt, hitPoints, HIT_TYPES, pts, reviewReason, shiftsText, timeText, trainerMessage,
  type Data, type Driver, type Hit, type HitType,
} from './rules'
import { sampleData } from './sample'

/* DRAFT (Clifford, 2026-12-22): sample data, saved in this browser only. The Cortex feed, shared storage and the
   HR PIN come once the rules and layout are settled. Not linked from the HR page yet. */

const KEY = 'brdzSafetyDraft:v1'
const today = () => new Date().toLocaleDateString('en-CA')
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const field = 'w-full rounded-lg border border-[var(--br-line)] bg-white px-2.5 py-2 text-sm'
const small = `${btn} !px-3 !py-1.5`
const smallRed = `${btnPrimary} !px-3 !py-1.5`

function load(): Data {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null') as Data | null; if (v?.hits) return v } catch { /* blocked */ }
  return sampleData(today())
}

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

interface Ctx { data: Data; patch: (id: string, p: Partial<Hit>) => void; person: (id?: string) => string }

function Card({ hit, ctx, children }: { hit: Hit; ctx: Ctx; children?: ReactNode }) {
  const [editing, setEditing] = useState(false)
  const { data, patch, person } = ctx
  const locals = data.drivers.filter((d) => d.station === hit.station)
  // A change to the facts throws away an edited message, so the text never disagrees with the points.
  const fact = (p: Partial<Hit>) => patch(hit.id, { ...p, message: undefined, trainerMessage: undefined, ...('type' in p ? { points: undefined, review: undefined } : {}) })
  return (
    <article className="rounded-[14px] border border-[var(--br-line)] bg-white p-4" aria-label={`${person(hit.driverId)}, ${HIT_TYPES[hit.type].label}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-base font-extrabold">{person(hit.driverId)}</h4>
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

function Effect({ data, hit, id, name }: { data: Data; hit: Hit; id: string; name: string }) {
  const e = effect(data, hit, id)
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-[10px] bg-[var(--br-bg)] px-3 py-2 text-sm">
      <span className="font-semibold">{name}</span>
      <span>+{fmt(e.add)}, balance {fmt(e.before)} → <b>{fmt(e.after)}</b>, <b className={e.shifts ? 'text-[var(--br-bad)]' : 'text-[var(--br-good)]'}>{e.shifts ? `loses ${shiftsText(e.shifts)}` : 'no shift lost'}</b></span>
    </div>
  )
}

function MessageBox({ label, text, onChange }: { label: string; text: string; onChange: (v: string) => void }) {
  return (
    <div className="mt-3">
      <Label text={label}><textarea className={`${field} leading-snug`} rows={Math.max(5, Math.ceil(text.length / 42))} value={text} onChange={(e) => onChange(e.target.value)} /></Label>
      <div className="mt-1.5"><CopyButton text={text} label="Copy message" /></div>
    </div>
  )
}

function TodoCard({ hit, ctx }: { hit: Hit; ctx: Ctx }) {
  const { data, patch, person } = ctx
  const why = reviewReason(data, hit)
  const back = <button type="button" className={small} onClick={() => patch(hit.id, { status: 'new', review: undefined })}>Back to undetermined</button>
  if (hit.type === 'yellow') {
    const text = hit.message ?? driverMessage(data, hit)
    return (
      <Card hit={hit} ctx={ctx}>
        <MessageBox label="Call notes" text={text} onChange={(message) => patch(hit.id, { message })} />
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={smallRed} onClick={() => patch(hit.id, { status: 'archived', outcome: 'coached', message: text, sentOn: today(), closedOn: today() })}>Call made</button>{back}</div>
      </Card>
    )
  }
  if (why && !hit.review) return (
    <Card hit={hit} ctx={ctx}>
      <div className="mt-3 rounded-[10px] bg-[var(--br-bad-bg)] p-3 text-sm text-[var(--br-bad)]"><b>Formal review needed: {why}.</b> Record the decision before a message goes out.</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={smallRed} onClick={() => patch(hit.id, { review: 'points' })}>Keep driver, give {pts(hitPoints(hit))}</button>
        <button type="button" className={small} onClick={() => patch(hit.id, { review: 'terminated', status: 'archived', outcome: 'terminated', closedOn: today() })}>Terminated</button>
        {back}
      </div>
    </Card>
  )
  const text = hit.message ?? driverMessage(data, hit)
  const trainerText = hit.trainerId ? hit.trainerMessage ?? trainerMessage(data, hit) : undefined
  const lost = effect(data, hit).shifts
  return (
    <Card hit={hit} ctx={ctx}>
      <div className="mt-3 grid gap-1.5">
        <Effect data={data} hit={hit} id={hit.driverId} name={person(hit.driverId)} />
        {hit.trainerId ? <Effect data={data} hit={hit} id={hit.trainerId} name={`${person(hit.trainerId)} (trainer, 25%)`} /> : null}
      </div>
      {lost ? <div className="mt-3"><Label text={`Which ${lost === 1 ? 'shift' : 'shifts'}? Added to the message`}><input className={field} placeholder="Example: Sat, Dec 26" value={hit.shiftNote || ''} onChange={(e) => patch(hit.id, { shiftNote: e.target.value, message: undefined })} /></Label></div> : null}
      <MessageBox label={`Message to ${person(hit.driverId)}`} text={text} onChange={(message) => patch(hit.id, { message })} />
      {hit.trainerId && trainerText !== undefined ? <MessageBox label={`Message to ${person(hit.trainerId)} (trainer)`} text={trainerText} onChange={(v) => patch(hit.id, { trainerMessage: v })} /> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={smallRed} disabled={hitPoints(hit) <= 0} onClick={() => patch(hit.id, { status: 'assign', sentOn: today(), message: text, trainerMessage: trainerText })}>I sent it</button>
        {back}
      </div>
      {hitPoints(hit) <= 0 ? <p className="mt-2 text-[13px] text-[var(--br-bad)]">Set the points first, under Edit.</p> : null}
    </Card>
  )
}

function AssignCard({ hit, ctx }: { hit: Hit; ctx: Ctx }) {
  const { data, patch, person } = ctx
  function confirm() {
    const e = effect(data, hit)
    patch(hit.id, { status: 'archived', outcome: 'points', closedOn: today(), told: { before: e.before, after: e.after, shifts: e.shifts } })
  }
  return (
    <Card hit={hit} ctx={ctx}>
      <div className="mt-3 grid gap-1.5">
        <Effect data={data} hit={hit} id={hit.driverId} name={person(hit.driverId)} />
        {hit.trainerId ? <Effect data={data} hit={hit} id={hit.trainerId} name={`${person(hit.trainerId)} (trainer, 25%)`} /> : null}
      </div>
      <p className="mt-2 text-[13px] text-[var(--br-muted)]">Message sent {hit.sentOn ? dayText(hit.sentOn) : ''}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={smallRed} disabled={hitPoints(hit) <= 0} onClick={confirm}>Confirm points</button>
        <button type="button" className={small} onClick={() => patch(hit.id, { status: 'todo', sentOn: undefined })}>Not sent yet</button>
      </div>
    </Card>
  )
}

function Column({ title, hint, hits, empty, children }: { title: string; hint: string; hits: number; empty: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-lg font-extrabold">{title} <span className="text-[var(--br-red)]">{hits}</span></h3>
      <p className="mb-3 text-[13px] text-[var(--br-muted)]">{hint}</p>
      <div className="grid gap-3">{hits ? children : <p className="rounded-[14px] border border-dashed border-[var(--br-line)] p-4 text-sm text-[var(--br-muted)]">{empty}</p>}</div>
    </section>
  )
}

function AddHit({ data, station, save, close }: { data: Data; station: StationId; save: (h: Hit, d?: Driver) => void; close: () => void }) {
  const [st, setSt] = useState<StationId>(station)
  const [error, setError] = useState('')
  const [type, setType] = useState<HitType>('speeding')
  const locals = data.drivers.filter((d) => d.station === st)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), get = (k: string) => String(f.get(k) || '').trim()
    const find = (name: string) => locals.find((d) => d.name.toLowerCase() === name.toLowerCase())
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

function Balances({ data, scope, update }: { data: Data; scope: string; update: (fn: (d: Data) => Data) => void }) {
  const [open, setOpen] = useState('')
  const rows = data.drivers.filter((d) => scope === 'BOTH' || d.station === scope).map((d) => ({ d, b: balanceOf(data, d.id, today()) }))
    .sort((x, y) => y.b.balance - x.b.balance || x.d.name.localeCompare(y.d.name))
  function setBalance(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    update((d) => ({ ...d, sets: [...d.sets, { id: newId(), driverId: id, date: today(), balance: Number(f.get('balance')), lastHit: String(f.get('lastHit') || '') || undefined, note: String(f.get('note') || '') || undefined }] }))
    setOpen('')
  }
  const cell = 'border-t border-[var(--br-line)] px-3 py-2.5 text-left align-top'
  return (
    <div className="overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
      <table className="w-full min-w-[620px] border-collapse text-sm">
        <thead><tr className="text-[13px] text-[var(--br-muted)]">{['Driver', 'Balance', 'Last hit', 'Next change', ''].map((h) => <th key={h} className="px-3 py-2.5 text-left font-semibold">{h}</th>)}</tr></thead>
        <tbody>{rows.map(({ d, b }) => (
          <tr key={d.id}>
            <td className={cell}><b>{d.name}</b><div className="text-[13px] text-[var(--br-muted)]">{d.station}{d.firstRoute ? ` · new, first route ${dayText(d.firstRoute)}` : ''}</div></td>
            <td className={`${cell} text-lg font-extrabold ${b.balance >= 2 ? 'text-[var(--br-bad)]' : b.balance > 0 ? 'text-[var(--br-warn)]' : 'text-[var(--br-good)]'}`}>{fmt(b.balance)}</td>
            <td className={cell}>{b.lastHit ? dayText(b.lastHit) : 'None on record'}</td>
            <td className={cell}>{b.next ? <>{fmt(b.next.to)} on {dayText(b.next.date)}<div className="text-[13px] text-[var(--br-muted)]">{b.next.why}</div></> : 'None'}</td>
            <td className={cell}>
              {open === d.id ? (
                <form className="grid w-56 gap-2" onSubmit={(e) => setBalance(e, d.id)}>
                  <Label text="Balance"><input className={field} name="balance" type="number" step="0.25" required defaultValue={b.balance} /></Label>
                  <Label text="Last hit"><input className={field} name="lastHit" type="date" max={today()} defaultValue={b.lastHit} /></Label>
                  <Label text="Reason"><input className={field} name="note" required /></Label>
                  <div className="flex gap-2"><button type="submit" className={smallRed}>Save</button><button type="button" className={small} onClick={() => setOpen('')}>Cancel</button></div>
                </form>
              ) : <button type="button" className={small} onClick={() => setOpen(d.id)}>Set balance</button>}
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

const OUTCOME = { points: 'Points given', dismissed: 'Dispute won', coached: 'Coaching call', terminated: 'Terminated' }

function Archive({ hits, ctx }: { hits: Hit[]; ctx: Ctx }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState('')
  const { patch, person } = ctx
  const shown = hits.filter((h) => `${person(h.driverId)} ${person(h.trainerId)} ${HIT_TYPES[h.type].label} ${OUTCOME[h.outcome || 'points']}`.toLowerCase().includes(q.trim().toLowerCase()))
  // Points and calls go back one step; a won dispute goes back to the dispute, a termination to the review.
  const reopen = (h: Hit) => patch(h.id, { status: h.outcome === 'points' ? 'assign' : h.outcome === 'dismissed' ? 'disputed' : 'todo', outcome: undefined, review: h.outcome === 'terminated' ? undefined : h.review, closedOn: undefined, told: undefined })
  return (
    <>
      <input className={`${field} mb-3 max-w-sm`} type="search" aria-label="Search the archive" placeholder="Search driver or type" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid gap-2">{shown.map((h) => (
        <article key={h.id} className="rounded-[14px] border border-[var(--br-line)] bg-white px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><b className="text-base">{person(h.driverId)}</b>{h.trainerId ? <span className="text-[var(--br-muted)]"> with trainer {person(h.trainerId)}</span> : null}
              <div>{HIT_TYPES[h.type].label}, {dayText(h.date)} <span className="text-[var(--br-muted)]">· {h.station}{h.closedOn ? ` · closed ${dayText(h.closedOn)}` : ''}</span></div></div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">{OUTCOME[h.outcome || 'points']}{h.told ? `: +${fmt(hitPoints(h))}, balance ${fmt(h.told.after)}, ${h.told.shifts ? `lost ${shiftsText(h.told.shifts)}` : 'no shift lost'}` : ''}</span>
              {h.message ? <button type="button" className={small} aria-expanded={open === h.id} onClick={() => setOpen(open === h.id ? '' : h.id)}>{open === h.id ? 'Hide message' : 'Show message'}</button> : null}
              <button type="button" className={small} onClick={() => reopen(h)}>Reopen</button>
            </div>
          </div>
          {open === h.id ? <p className="mt-2 max-w-3xl rounded-[10px] bg-[var(--br-bg)] p-3 whitespace-pre-wrap">{h.message}{h.trainerMessage ? `\n\nTo the trainer: ${h.trainerMessage}` : ''}</p> : null}
        </article>
      ))}{shown.length ? null : <p className="text-sm text-[var(--br-muted)]">Nothing here yet.</p>}</div>
    </>
  )
}

const RULES = [
  'Shifts lost follow the balance after the hit: 1 is one shift, 2 is two, 3 or more is three. At 0 or below, none.',
  'A trainer’s 25% share costs a shift only when it brings the trainer to a new whole number. The trainee still gets the full points.',
  'New drivers start at −2. If the extra free point is unused after 3 weeks, they move to −1.',
  'The 6 and 12 week clocks run from the day of the hit, not the day the message went out.',
  'Yellow lights lead to a coaching call and do not restart the clock.',
  'A red light, or 3 points in a day, stops at a formal review before any message can go out.',
]

export function SafetyPage() {
  const { scope, concrete } = useStation()
  const [data, setData] = useState<Data>(load)
  const [tab, setTab] = useState<'work' | 'balances' | 'archive'>('work')
  const [adding, setAdding] = useState(false)
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* blocked */ } }, [data])
  const names = useMemo(() => new Map(data.drivers.map((d) => [d.id, d.name])), [data.drivers])
  const ctx: Ctx = {
    data,
    patch: (id, p) => setData((d) => ({ ...d, hits: d.hits.map((h) => (h.id === id ? { ...h, ...p } : h)) })),
    person: (id) => (id && names.get(id)) || '',
  }
  const here = data.hits.filter((h) => scope === 'BOTH' || h.station === scope).sort((a, b) => (`${a.date}${a.time}` < `${b.date}${b.time}` ? -1 : 1))
  const by = (s: Hit['status']) => here.filter((h) => h.status === s)
  const fresh = by('new'), disputed = by('disputed'), todo = by('todo'), assign = by('assign')
  const archive = by('archived').sort((a, b) => ((a.closedOn || a.date) < (b.closedOn || b.date) ? 1 : -1))
  const legit = (h: Hit) => ctx.patch(h.id, { status: 'todo' })
  const TABS = [['work', `Work list (${fresh.length + disputed.length + todo.length + assign.length})`], ['balances', 'Point balances'], ['archive', `Archive (${archive.length})`]] as const
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Human Resources', to: '/hr' }, { label: 'Safety Downgrades' }]} />
      <h2 className="mb-3 text-[22px] font-extrabold">Safety Downgrades</h2>
      <Note kind="warn">Draft with made-up drivers. What you do here saves only in this browser, and no one gets a message.</Note>
      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="View">
          {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? btnPrimary : btn} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => { setTab('work'); setAdding(true) }}>Add a hit</button>
          <button type="button" className={btn} onClick={() => setData(sampleData(today()))}>Reset sample</button>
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
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={smallRed} onClick={() => legit(h)}>Legitimate</button>
                      <button type="button" className={small} onClick={() => ctx.patch(h.id, { status: 'disputed' })}>Dispute</button>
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
                    </div>
                  </Card>
                ))}
              </Column>
            </div>
            <Column title="Downgrades" hint="Copy the message, send it yourself, then mark it sent." hits={todo.length} empty="No downgrades waiting.">{todo.map((h) => <TodoCard key={h.id} hit={h} ctx={ctx} />)}</Column>
            <Column title="Assign points" hint="Confirm who gets the points. Balances change here." hits={assign.length} empty="No points waiting.">{assign.map((h) => <AssignCard key={h.id} hit={h} ctx={ctx} />)}</Column>
          </div>
        </>
      ) : tab === 'balances' ? <Balances data={data} scope={scope} update={setData} /> : <Archive hits={archive} ctx={ctx} />}
      <details className="mt-8 max-w-3xl text-sm">
        <summary className="cursor-pointer font-bold">How this draft reads the policy where it is unclear</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">{RULES.map((r) => <li key={r}>{r}</li>)}</ul>
      </details>
    </>
  )
}
