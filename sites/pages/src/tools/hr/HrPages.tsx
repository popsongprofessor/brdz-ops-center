import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState, Tile } from '../../components/ui'
import { pinPost } from '../../lib/appsScript'
import { emailOk, TERM_REASONS, termMatches } from './match'

const TOKEN = 'brdzHrToken'
const WHO = 'brdzHrWho'
const EMAIL = 'brdzHrTermEmail'

const TILES = [
  { to: '/hr/shift-swaps', name: 'Shift Swaps', desc: 'Approve or deny matched swaps from #shift-swaps' },
  { to: '/hr/writeups', name: 'Attendance Write Ups', desc: 'Approve call-out writeups before they go out in 9mo' },
  { to: '/hr/discord-flags', name: 'HR Flags', desc: 'Messages flagged from Discord for HR review' },
  { to: '/hr/termination', name: 'Termination Rationale', desc: 'Evidence PDF for a for-cause termination (unemployment claims)' },
]

function token() { try { return sessionStorage.getItem(TOKEN) || '' } catch { return '' } }

async function hr(action: string, body: Record<string, unknown> = {}) {
  return pinPost(SCRIPT.hr, action, token(), body)
}

export function HrHub() {
  const { station } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Human Resources' }]} />
      <h2 className="text-[22px] font-extrabold">Human Resources · {station}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Pick a tool. Shift Swaps opens without a PIN. Attendance Write Ups, HR Flags, and Termination Rationale use the HR PIN.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {TILES.map((tile) => <Tile key={tile.to} to={tile.to} name={tile.name} desc={tile.desc} icon={<span className="text-2xl font-extrabold">HR</span>} />)}
      </div>
    </>
  )
}

export function HrTool() {
  const { tool = '' } = useParams()
  const [search] = useSearchParams()
  const history = search.get('tab') === 'history'
  const { station } = useStation()
  const open = tool === 'shift-swaps'
  const [authed, setAuthed] = useState(() => open || !!token())
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WHO) || '' } catch { return '' } })
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState('')
  const [bad, setBad] = useState(false)
  const [items, setItems] = useState<Record<string, unknown>[]>([])
  const [drivers, setDrivers] = useState<{ name: string; status?: string; aliases?: string }[]>([])
  const [requests, setRequests] = useState<Record<string, unknown>[]>([])
  const [chosen, setChosen] = useState('')
  const [query, setQuery] = useState('')
  const [reasons, setReasons] = useState<string[]>([])
  const [email, setEmail] = useState(() => { try { return localStorage.getItem(EMAIL) || '' } catch { return '' } })
  const [note, setNote] = useState('')
  const [termDate, setTermDate] = useState('')

  useEffect(() => { if (authed) void load() }, [tool, station, history, authed])

  async function login(event: FormEvent) {
    event.preventDefault()
    setStatus('Checking…')
    const result = await hr('login', { who, pin })
    if (!result.ok) { setStatus(String(result.message || result.error || 'Could not sign in')); setBad(true); return }
    try { sessionStorage.setItem(TOKEN, String(result.token || '')); localStorage.setItem(WHO, String(result.who || who)) } catch { /* ignore */ }
    setAuthed(true)
    setStatus('')
  }

  async function load() {
    setStatus('Loading…')
    setBad(false)
    try {
      if (tool === 'termination') {
        const [driversResult, listResult] = await Promise.all([hr('termDrivers', { station }), hr('termList', { station })])
        if (!driversResult.ok || !listResult.ok) throw new Error(String(driversResult.error || listResult.error || 'Could not load'))
        setDrivers((driversResult.drivers as typeof drivers) || [])
        setRequests((listResult.requests as Record<string, unknown>[]) || [])
      } else if (tool === 'discord-flags') {
        const result = await hr('list', { queue: 'flags' })
        if (!result.ok) throw new Error(String(result.error || 'Could not load'))
        setItems(((history ? result.history : result.pending) as Record<string, unknown>[]) || [])
      } else {
        const queue = tool === 'writeups' ? 'writeups' : 'swaps'
        const result = await hr('list', { queue, station, older: history && tool === 'writeups' })
        if (!result.ok) throw new Error(String(result.error || 'Could not load'))
        setItems(((history ? result.history : result.pending) as Record<string, unknown>[]) || [])
      }
      setStatus('')
    } catch (error) {
      if (error instanceof Error && 'auth' in error) setAuthed(false)
      setStatus(error instanceof Error ? error.message : 'Could not load')
      setBad(true)
    }
  }

  async function decide(id: string, decision: string, itemNote = '') {
    const queue = tool === 'writeups' ? 'writeups' : 'swaps'
    const extra = open ? { who: who || localStorage.getItem(WHO) || '' } : {}
    if (open) { try { localStorage.setItem(WHO, who) } catch { /* ignore */ } }
    const result = await hr('decide', { queue, items: [{ id, decision, note: itemNote }], ...extra })
    if (!result.ok) { setStatus(String(result.error || 'Could not save')); setBad(true); return }
    await load()
  }

  async function reviewFlag(id: string, flagStatus: string, reviewer: string, reviewNotes: string) {
    const result = await hr('reviewFlag', { id, status: flagStatus, reviewer, reviewNotes })
    if (!result.ok) { setStatus(String(result.error || 'Could not save')); setBad(true); return }
    await load()
  }

  async function createTerm(event: FormEvent) {
    event.preventDefault()
    const name = chosen || (!drivers.length && query.trim().length >= 3 ? query.trim() : '')
    if (!name || !reasons.length || !emailOk(email)) { setStatus('Pick a driver, at least one reason, and a valid email.'); setBad(true); return }
    try { localStorage.setItem(EMAIL, email.trim()) } catch { /* ignore */ }
    const result = await hr('termCreate', { station, driver: name, reasons, email: email.trim(), note, terminationDate: termDate })
    if (!result.ok) { setStatus(String(result.error || 'Could not queue')); setBad(true); return }
    setStatus(`Queued ${(result.request as { 'Request ID'?: string } | undefined)?.['Request ID'] || ''}. The robot will email the PDF.`)
    setBad(false)
    setChosen('')
    setQuery('')
    setReasons([])
    setNote('')
    await load()
  }

  const title = TILES.find((tile) => tile.to.endsWith(tool))?.name || 'Human Resources'
  if (!authed) {
    return (
      <>
        <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Human Resources', to: '/hr' }, { label: title }]} />
        <form className="max-w-md rounded-[14px] border border-[var(--br-line)] bg-white p-4" onSubmit={(event) => { void login(event) }}>
          <h2 className="text-lg font-extrabold">HR PIN</h2>
          <p className="my-2 text-sm text-[var(--br-muted)]">Attendance Write Ups, HR Flags and Termination Rationale hold discipline records, so they have their own HR PIN. Your name is recorded on every decision.</p>
          <label className="block text-sm font-bold">Your name<input className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" required value={who} onChange={(event) => setWho(event.target.value)} /></label>
          <label className="mt-2 block text-sm font-bold">PIN<input className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" type="password" inputMode="numeric" required value={pin} onChange={(event) => setPin(event.target.value)} /></label>
          <button className={`${btnPrimary} mt-3`} type="submit">Open HR tools</button>
          {status ? <p className={`mt-2 text-sm ${bad ? 'font-bold text-[var(--br-bad)]' : ''}`}>{status}</p> : null}
        </form>
      </>
    )
  }

  const suggestions = query && !chosen ? termMatches(query, drivers) : []
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Human Resources', to: '/hr' }, { label: title }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">{title} · {station}</h2>
        <div className="flex gap-2">
          <button type="button" className={btn} onClick={() => { void load() }}>Refresh</button>
          {!open ? <button type="button" className={btn} onClick={() => { try { sessionStorage.removeItem(TOKEN) } catch { /* ignore */ } void hr('logout').catch(() => undefined); setAuthed(false) }}>Sign out</button> : null}
        </div>
      </div>
      {open ? <label className="mb-3 block text-sm font-bold">Your name<input className="ml-2 rounded-lg border border-[var(--br-line)] px-2 py-1" value={who} onChange={(event) => setWho(event.target.value)} placeholder="Recorded on each decision" /></label> : null}
      {tool !== 'termination' ? <div className="mb-3 flex gap-3 text-sm font-bold"><Link to={`/hr/${tool}`} aria-current={!history}>Pending</Link><Link to={`/hr/${tool}?tab=history`} aria-current={history}>History</Link></div> : null}
      {status ? <p className={`mb-2 text-sm ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{status}</p> : null}
      {tool === 'termination' ? (
        <form className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4" onSubmit={(event) => { void createTerm(event) }}>
          <h3 className="font-extrabold">New request</h3>
          <p className="my-2 text-sm text-[var(--br-muted)]">Builds a factual PDF for unemployment claims. The robot pulls the last 6 months from Cortex and every 9MO write-up, then emails the PDF.</p>
          <label className="block text-sm font-bold">Driver<input className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={query} role="combobox" aria-autocomplete="list" onChange={(event) => { setQuery(event.target.value); setChosen('') }} placeholder="Start typing a name…" /></label>
          {chosen ? <p className="mt-1 text-sm font-bold text-[var(--br-good)]">✓ {chosen}</p> : null}
          {suggestions.length ? <ul className="mt-1 rounded-lg border border-[var(--br-line)]">{suggestions.map((match) => <li key={match.name}><button type="button" className="w-full px-2 py-1 text-left" onClick={() => { setChosen(match.name); setQuery(match.name) }}>{match.name} <span className="text-[var(--br-muted)]">{match.status && match.status !== 'Active' ? match.status : ''}</span></button></li>)}</ul> : null}
          <div className="my-3 grid gap-2 sm:grid-cols-2">{TERM_REASONS.map((reason) => <label key={reason.k} className="text-sm"><input type="checkbox" className="mr-2" checked={reasons.includes(reason.k)} onChange={(event) => setReasons(event.target.checked ? [...reasons, reason.k] : reasons.filter((item) => item !== reason.k))} /><b>{reason.k}</b><span className="block text-[var(--br-muted)]">{reason.d}</span></label>)}</div>
          <p className="text-xs text-[var(--br-muted)]">9MO write-ups are always included.</p>
          <label className="mt-2 block text-sm font-bold">Your email<input type="email" required className="mt-1 w-full rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label className="mt-2 block text-sm font-bold">Termination date (optional)<input type="date" className="mt-1 rounded-lg border border-[var(--br-line)] px-2 py-1.5" value={termDate} onChange={(event) => setTermDate(event.target.value)} /></label>
          <label className="mt-2 block text-sm font-bold">Note<textarea className="mt-1 w-full rounded-lg border border-[var(--br-line)] p-2" value={note} onChange={(event) => setNote(event.target.value)} /></label>
          <button className={`${btnPrimary} mt-3`} type="submit">Generate PDF</button>
          <ul className="mt-4 space-y-2 text-sm">{requests.map((request) => <li key={String(request['Request ID'] || request.Driver)}><b>{String(request.Driver || '')}</b> · {String(request.Status || '')} {request.Download ? <button type="button" className="ml-2 text-[var(--br-red)]" onClick={() => { void hr('termDownload', { id: request['Request ID'] }).then((file) => { if (file.base64) downloadPdf(String(file.name || 'termination.pdf'), String(file.base64)) }) }}>Download</button> : null}</li>)}</ul>
        </form>
      ) : items.length === 0 ? <EmptyState title={history ? 'Nothing in history.' : 'Nothing waiting.'} /> : items.map((item) => <QueueCard key={String(item['Item ID'] || item.id)} item={item} tool={tool} history={history} onDecide={decide} onFlag={reviewFlag} />)}
    </>
  )
}

function QueueCard({ item, tool, history, onDecide, onFlag }: { item: Record<string, unknown>; tool: string; history: boolean; onDecide: (id: string, decision: string, note?: string) => Promise<void>; onFlag: (id: string, status: string, reviewer: string, notes: string) => Promise<void> }) {
  const [note, setNote] = useState(String(item.Note || ''))
  const [flagStatus, setFlagStatus] = useState(String(item.Status || 'New'))
  const [reviewer, setReviewer] = useState('')
  const [notes, setNotes] = useState('')
  const id = String(item['Item ID'] || item.id || '')
  const hard = String(item['Hard Stop']).toUpperCase() === 'TRUE'
  const title = tool === 'shift-swaps'
    ? (/trade/i.test(String(item.Type)) ? `${item.Giver} ↔ ${item.Receiver}` : `${item.Receiver} picks up ${item.Giver}'s shift`)
    : String(item.Driver || item.Author || item.Summary || id)
  return (
    <article className="mb-3 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <h3 className="font-extrabold">{title}</h3>
      <p className="text-sm text-[var(--br-muted)]">{[item.Type, item.Shift, item.Recommendation, item.Status].filter(Boolean).map(String).join(' · ')}</p>
      {Array.isArray(item.checks) ? <ul className="my-2 text-sm">{(item.checks as { severity?: string; detail?: string; label?: string }[]).map((check, index) => <li key={index} className={check.severity && check.severity !== 'ok' ? 'text-[var(--br-bad)]' : ''}>{check.detail || check.label}</li>)}</ul> : null}
      {tool === 'discord-flags' && !history ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <select aria-label="Flag status" className="rounded border border-[var(--br-line)] px-2 py-1" value={flagStatus} onChange={(event) => setFlagStatus(event.target.value)}>{['New', 'Reviewed', 'Dismissed'].map((option) => <option key={option}>{option}</option>)}</select>
          <input className="rounded border border-[var(--br-line)] px-2 py-1" placeholder="Reviewer" value={reviewer} onChange={(event) => setReviewer(event.target.value)} />
          <input className="min-w-48 flex-1 rounded border border-[var(--br-line)] px-2 py-1" placeholder="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
          <button type="button" className={btnPrimary} onClick={() => { void onFlag(id, flagStatus, reviewer, notes) }}>Save review</button>
        </div>
      ) : !history ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <input className="min-w-40 flex-1 rounded border border-[var(--br-line)] px-2 py-1" placeholder="Note (optional)" value={note} onChange={(event) => setNote(event.target.value)} />
          <button type="button" className={btnPrimary} disabled={hard} title={hard ? 'Breaks a hard limit' : undefined} onClick={() => { void onDecide(id, 'approve', note) }}>Approve</button>
          <button type="button" className={btn} onClick={() => { void onDecide(id, 'deny', note) }}>Deny</button>
        </div>
      ) : <button type="button" className={`${btn} mt-2`} onClick={() => { if (window.confirm('Move this back to Pending?')) void onDecide(id, 'undo') }}>Undo</button>}
      {hard ? <p className="mt-2 text-sm font-bold text-[var(--br-bad)]">Can't be approved: it breaks a hard limit.</p> : null}
    </article>
  )
}

function downloadPdf(name: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
