import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState, Tile } from '../../components/ui'
import { pinPost } from '../../lib/appsScript'

const TOKEN = 'brdzOnboardingToken'
const WHO = 'brdzOnboardingWho'

const TILES = [
  { to: '/onboarding/board', name: 'Pipeline Board', desc: 'Every candidate by step, with stall alerts' },
  { to: '/onboarding/flags', name: 'Flags', desc: 'Stalled, ready for training, Cortex and checklist mismatches, drug tests' },
  { to: '/onboarding/intake', name: 'New Hire Intake', desc: 'Add a candidate and get the Cortex invite fields' },
  { to: '/onboarding/offboard', name: 'Offboarding', desc: 'Final date, reason, removed from Cortex and Drive' },
  { to: '/onboarding/settings', name: 'Settings', desc: 'Stall thresholds and text templates' },
]

function token() { try { return sessionStorage.getItem(TOKEN) || '' } catch { return '' } }
async function ob(action: string, body: Record<string, unknown> = {}) {
  return pinPost(SCRIPT.onboarding, action, token(), body)
}

export function OnboardingHub() {
  const { station } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Onboarding' }]} />
      <h2 className="text-[22px] font-extrabold">Onboarding · {station}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Candidate records hold phone numbers and document links, so the tools behind this hub use the Onboarding PIN.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {TILES.map((tile) => <Tile key={tile.to} to={tile.to} name={tile.name} desc={tile.desc} icon={<span className="text-lg font-extrabold">OB</span>} />)}
      </div>
    </>
  )
}

interface Candidate { id: string; name: string; lane?: string; offerDate?: string; daysSinceOffer?: number; training_date?: string; ready?: boolean; flags?: { type: string; label: string }[]; phone?: string; email?: string }

export function OnboardingTool() {
  const params = useParams()
  const tool = params.tool || (params.id ? 'person' : '')
  const id = params.id || ''
  const { station } = useStation()
  const [authed, setAuthed] = useState(() => !!token())
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WHO) || '' } catch { return '' } })
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState('')
  const [bad, setBad] = useState(false)
  const [list, setList] = useState<{ candidates: Candidate[]; groups?: { key: string; label: string }[]; drugTests?: { id: string; name?: string }[]; who?: string } | null>(null)
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<Record<string, string>>({})

  useEffect(() => { if (authed) void refresh() }, [authed, station, tool])

  async function login(event: FormEvent) {
    event.preventDefault()
    const result = await ob('login', { pin, who })
    if (!result.ok) { setStatus(String(result.message || result.error || 'Could not sign in')); setBad(true); return }
    try { sessionStorage.setItem(TOKEN, String(result.token || '')); localStorage.setItem(WHO, String(result.who || who)) } catch { /* ignore */ }
    setAuthed(true)
  }

  async function refresh() {
    setStatus('Loading…')
    try {
      const result = await ob('list', { station })
      if (!result.ok) throw new Error(String(result.error || 'Could not load'))
      setList(result as unknown as NonNullable<typeof list>)
      setStatus('')
      setBad(false)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not load')
      setBad(true)
      if (String(error).includes('sign in') || (error instanceof Error && error.message.includes('sign in'))) setAuthed(false)
    }
  }

  if (!authed) {
    return (
      <>
        <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Onboarding', to: '/onboarding' }, { label: 'Sign in' }]} />
        <form className="max-w-md rounded-[14px] border border-[var(--br-line)] bg-white p-4" onSubmit={(event) => { void login(event) }}>
          <h2 className="text-lg font-extrabold">Onboarding PIN</h2>
          <p className="my-2 text-sm text-[var(--br-muted)]">Candidate records hold phone numbers and document links, so this area has its own PIN. Your name goes on every change you make.</p>
          <label className="block text-sm font-bold">Your name<input required className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={who} onChange={(event) => setWho(event.target.value)} /></label>
          <label className="mt-2 block text-sm font-bold">PIN<input required type="password" inputMode="numeric" className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={pin} onChange={(event) => setPin(event.target.value)} /></label>
          <button className={`${btnPrimary} mt-3`} type="submit">Open onboarding</button>
          {status ? <p className={`mt-2 text-sm ${bad ? 'text-[var(--br-bad)]' : ''}`}>{status}</p> : null}
        </form>
      </>
    )
  }

  const candidates = (list?.candidates || []).filter((candidate) => !query || candidate.name.toLowerCase().includes(query.toLowerCase()))
  const lanes = (list?.groups || []).map((group) => ({ ...group, items: candidates.filter((candidate) => candidate.lane === group.key) }))
  const title = TILES.find((tile) => tile.to.endsWith(`/${tool}`))?.name || (tool === 'person' ? 'Candidate' : tool === 'settings' ? 'Settings' : 'Onboarding')

  async function submitIntake(event: FormEvent) {
    event.preventDefault()
    const result = await ob('intake', { form, allowDuplicate: false })
    if (!result.ok) { setStatus(String(result.error || 'Could not add')); setBad(true); return }
    setStatus('Candidate added.')
    setBad(false)
    setForm({})
    await refresh()
  }

  async function submitOffboard(event: FormEvent) {
    event.preventDefault()
    const result = await ob('offboard', { form: { ...form, id: form.id || id } })
    if (!result.ok) { setStatus(String(result.error || 'Could not offboard')); setBad(true); return }
    setStatus('Offboarding saved.')
    setBad(false)
  }

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Onboarding', to: '/onboarding' }, { label: title }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">{title} · {station}</h2>
        <div className="flex flex-wrap gap-2">
          <input className="rounded-lg border border-[var(--br-line)] px-2 py-1" placeholder="Search name" aria-label="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
          <Link className={btn} to="/onboarding/flags">Flags</Link>
          <Link className={btnPrimary} to="/onboarding/intake">+ New hire</Link>
          <button type="button" className={btn} onClick={() => { void refresh() }}>↻ Refresh</button>
          <button type="button" className={btn} onClick={() => { try { sessionStorage.removeItem(TOKEN) } catch { /* ignore */ } void ob('logout').catch(() => undefined); setAuthed(false) }}>Sign out</button>
        </div>
      </div>
      {status ? <p className={`mb-2 text-sm ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{status}</p> : null}
      {tool === 'board' || tool === '' ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {lanes.map((lane) => (
            <section key={lane.key} className="rounded-[14px] border border-[var(--br-line)] bg-white p-3">
              <h3 className="mb-2 font-extrabold">{lane.label} <b>{lane.items.length}</b></h3>
              {lane.items.sort((a, b) => (b.daysSinceOffer || 0) - (a.daysSinceOffer || 0)).map((candidate) => {
                const stalled = candidate.flags?.some((flag) => flag.type === 'stall')
                return <Link key={candidate.id} to={`/onboarding/person/${encodeURIComponent(candidate.id)}`} className={`mb-2 block rounded-lg border p-2 no-underline ${stalled ? 'border-[var(--br-bad)]' : candidate.ready ? 'border-[var(--br-good)]' : 'border-[var(--br-line)]'}`}><div className="font-bold text-[var(--br-ink)]">{candidate.name}</div><div className="text-xs text-[var(--br-muted)]">{candidate.offerDate ? `Offer ${candidate.offerDate} · ${candidate.daysSinceOffer} days` : 'No offer date'}</div></Link>
              })}
            </section>
          ))}
        </div>
      ) : null}
      {tool === 'flags' ? (
        <div>
          <button type="button" className={`${btn} mb-3`} onClick={() => { void ob('checklistCompare').then((result) => { setStatus(result.ok ? 'Checklist compared.' : String(result.error)); setBad(!result.ok); if (result.ok) void refresh() }) }}>Compare Onboarding Checklist</button>
          {(list?.drugTests || []).map((test) => (
            <article key={test.id} className="mb-2 rounded-lg border border-[var(--br-line)] bg-white p-3 text-sm">
              <b>Drug test</b> {test.name || test.id}
              <button type="button" className="ml-2 font-bold text-[var(--br-red)]" onClick={() => { if (window.confirm('Mark this result as not belonging to any candidate?')) void ob('rejectDrugTest', { id: test.id }).then(() => refresh()) }}>Not ours</button>
            </article>
          ))}
          {candidates.filter((candidate) => candidate.flags?.length || candidate.ready).map((candidate) => (
            <article key={candidate.id} className="mb-2 rounded-lg border border-[var(--br-line)] bg-white p-3">
              <Link to={`/onboarding/person/${encodeURIComponent(candidate.id)}`} className="font-bold">{candidate.name}</Link>
              <div className="text-sm">{(candidate.flags || []).map((flag) => flag.label).join(' · ') || (candidate.ready ? 'Ready for training' : '')}</div>
            </article>
          ))}
        </div>
      ) : null}
      {tool === 'intake' ? (
        <form className="max-w-xl rounded-[14px] border border-[var(--br-line)] bg-white p-4" onSubmit={(event) => { void submitIntake(event) }}>
          {['name', 'phone', 'email', 'station', 'offerDate'].map((field) => <label key={field} className="mb-2 block text-sm font-bold capitalize">{field}<input required={field === 'name'} className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={form[field] || (field === 'station' ? station : '')} onChange={(event) => setForm({ ...form, [field]: event.target.value })} /></label>)}
          <button className={btnPrimary} type="submit">Add candidate</button>
        </form>
      ) : null}
      {tool === 'offboard' ? (
        <form className="max-w-xl rounded-[14px] border border-[var(--br-line)] bg-white p-4" onSubmit={(event) => { void submitOffboard(event) }}>
          <label className="mb-2 block text-sm font-bold">Candidate
            <select required className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={form.id || id} onChange={(event) => setForm({ ...form, id: event.target.value })}>
              <option value="">Choose…</option>
              {(list?.candidates || []).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </select>
          </label>
          <label className="mb-2 block text-sm font-bold">Final date<input type="date" required className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={form.finalDate || ''} onChange={(event) => setForm({ ...form, finalDate: event.target.value })} /></label>
          <label className="mb-2 block text-sm font-bold">Reason<textarea required className="mt-1 w-full rounded-lg border border-[var(--br-line)] p-2" value={form.reason || ''} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
          <button className={btnPrimary} type="submit">Offboard</button>
        </form>
      ) : null}
      {tool === 'person' && id ? <Person id={id} onSaved={() => { void refresh() }} /> : null}
      {tool === 'settings' ? <Settings onSaved={(message) => { setStatus(message); void refresh() }} /> : null}
      {!list && !status ? <EmptyState title="Loading the pipeline…" /> : null}
      <p className="mt-4 text-xs text-[var(--br-muted)]"><Link to="/onboarding/settings">Stall thresholds & text templates</Link> · signed in as {list?.who || who}</p>
    </>
  )
}

function Person({ id, onSaved }: { id: string; onSaved: () => void }) {
  const [person, setPerson] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { void ob('get', { id }).then((result) => { if (!result.ok) setError(String(result.error)); else setPerson((result.candidate as Record<string, unknown>) || result) }) }, [id])
  if (error) return <p className="font-bold text-[var(--br-bad)]">{error}</p>
  if (!person) return <p>Loading candidate…</p>
  return (
    <section className="rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <h3 className="text-lg font-extrabold">{String(person.name || id)}</h3>
      <p className="text-sm text-[var(--br-muted)]">{String(person.phone || '')} {String(person.email || '')}</p>
      <Link className={`${btn} mt-3 inline-flex`} to={`/onboarding/offboard?id=${encodeURIComponent(id)}`}>Offboard…</Link>
      <button type="button" className={`${btnPrimary} ml-2`} onClick={() => { void ob('nudgePreview', { id, step: 'offer' }).then((preview) => setError(preview.ok ? `Preview: ${String(preview.text || 'ready')}` : String(preview.error))) }}>Preview nudge</button>
      {error ? <p className="mt-2 text-sm">{error}</p> : null}
      <button type="button" className="mt-2 block text-sm font-bold text-[var(--br-red)]" onClick={onSaved}>Reload list</button>
    </section>
  )
}

function Settings({ onSaved }: { onSaved: (message: string) => void }) {
  const [text, setText] = useState('')
  useEffect(() => { void ob('settings').then((result) => setText(JSON.stringify(result.settings || result, null, 2))) }, [])
  return (
    <form className="rounded-[14px] border border-[var(--br-line)] bg-white p-4" onSubmit={(event) => { event.preventDefault(); void ob('saveSettings', { settings: JSON.parse(text) as Record<string, unknown> }).then((result) => onSaved(result.ok ? 'Settings saved.' : String(result.error))) }}>
      <p className="mb-2 text-sm text-[var(--br-muted)]">Stall thresholds and text templates. This is the same settings object the Onboarding script stores.</p>
      <textarea className="min-h-48 w-full rounded-lg border border-[var(--br-line)] p-2 font-mono text-xs" value={text} onChange={(event) => setText(event.target.value)} />
      <button className={`${btnPrimary} mt-2`} type="submit">Save settings</button>
    </form>
  )
}
