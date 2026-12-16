import { useEffect, useMemo, useState } from 'react'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState } from '../../components/ui'
import { scriptPost } from '../../lib/appsScript'

const WHO = 'brdzVfWho'
interface Flag { flagId: string; status?: string; groundable?: string; issue?: string; vehicle?: string; note?: string; flaggedBy?: string; when?: string; resolutionNotes?: string; handledBy?: string; discordUrl?: string }

export function FlagsPage() {
  const { station } = useStation()
  const [scope, setScope] = useState<'station' | 'both'>('station')
  const [flags, setFlags] = useState<Flag[]>([])
  const [statuses, setStatuses] = useState<string[]>(['New', 'In Review', 'Resolved'])
  const [statusFilter, setStatusFilter] = useState('open')
  const [issue, setIssue] = useState('')
  const [ground, setGround] = useState('')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState('Loading vehicle flags…')
  const [bad, setBad] = useState(false)
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WHO) || '' } catch { return '' } })

  useEffect(() => { void load() }, [station, scope])

  async function load() {
    setMessage('Loading…')
    try {
      const result = await scriptPost(SCRIPT.robot.url, SCRIPT.vehicleFlagsKey, { action: 'vehicleFlagsList', station: scope === 'both' ? '' : station })
      setFlags((result.flags as Flag[]) || [])
      if (Array.isArray(result.statuses) && result.statuses.length) setStatuses(result.statuses as string[])
      setMessage('')
      setBad(false)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load flags')
      setBad(true)
    }
  }

  const issues = useMemo(() => [...new Set(flags.map((flag) => flag.issue).filter(Boolean))] as string[], [flags])
  const filtered = flags.filter((flag) => {
    const state = flag.status || 'New'
    if (statusFilter === 'open' && state !== 'New' && state !== 'In Review') return false
    if (statusFilter !== 'open' && statusFilter !== 'all' && state !== statusFilter) return false
    if (issue && flag.issue !== issue) return false
    if (ground && flag.groundable !== ground) return false
    const hay = `${flag.vehicle || ''} ${flag.note || ''} ${flag.flaggedBy || ''}`.toLowerCase()
    return !query || hay.includes(query.toLowerCase())
  })

  async function save(flag: Flag, nextStatus: string, notes: string) {
    try { localStorage.setItem(WHO, who) } catch { /* ignore */ }
    const result = await scriptPost(SCRIPT.robot.url, SCRIPT.vehicleFlagsKey, { action: 'vehicleFlagUpdate', id: flag.flagId, status: nextStatus, handledBy: who, resolutionNotes: notes })
    const updated = result.flag as Flag | undefined
    if (updated) setFlags((current) => current.map((item) => item.flagId === flag.flagId ? updated : item))
    setMessage('Saved.')
    setBad(false)
  }

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Fleet', to: '/fleet' }, { label: 'Vehicle Flags' }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Vehicle Flags · {scope === 'both' ? 'Both stations' : station}</h2>
        <button type="button" className={btnPrimary} onClick={() => { void load() }}>↻ Refresh</button>
      </div>
      <p className="mb-3 max-w-3xl text-[var(--br-muted)]">Fleet reviews vehicle issues flagged from Discord. There is no separate PIN; your name is recorded on each update.</p>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <label>Scope <select className="ml-1 rounded border border-[var(--br-line)] px-2 py-1" value={scope} onChange={(event) => setScope(event.target.value as 'station' | 'both')}><option value="station">{station}</option><option value="both">Both</option></select></label>
        <label>Issue <select className="ml-1 rounded border border-[var(--br-line)] px-2 py-1" value={issue} onChange={(event) => setIssue(event.target.value)}><option value="">All</option>{issues.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Groundable <select className="ml-1 rounded border border-[var(--br-line)] px-2 py-1" value={ground} onChange={(event) => setGround(event.target.value)}><option value="">All</option>{['Yes', 'No', 'Not sure'].map((item) => <option key={item}>{item}</option>)}</select></label>
        <input className="rounded border border-[var(--br-line)] px-2 py-1" placeholder="Search" aria-label="Search flags" value={query} onChange={(event) => setQuery(event.target.value)} />
        <input className="rounded border border-[var(--br-line)] px-2 py-1" placeholder="Your name" value={who} onChange={(event) => setWho(event.target.value)} />
      </div>
      <div className="mb-3 flex flex-wrap gap-1">{[['open', 'Open'], ...statuses.map((item) => [item, item] as [string, string]), ['all', 'All']].map(([id, label]) => <button key={id} type="button" aria-pressed={statusFilter === id} className={`rounded-full border px-3 py-1 text-sm font-bold ${statusFilter === id ? 'border-[var(--br-ink)] bg-[var(--br-ink)] text-white' : 'border-[var(--br-line)] bg-white'}`} onClick={() => setStatusFilter(id)}>{label}</button>)}</div>
      {message ? <p className={`mb-2 text-sm ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{message}</p> : null}
      {filtered.length === 0 && !bad ? <EmptyState title="No flags match." /> : filtered.map((flag) => <FlagCard key={flag.flagId} flag={flag} statuses={statuses} onSave={save} />)}
    </>
  )
}

function FlagCard({ flag, statuses, onSave }: { flag: Flag; statuses: string[]; onSave: (flag: Flag, status: string, notes: string) => Promise<void> }) {
  const [next, setNext] = useState(flag.status || 'New')
  const [notes, setNotes] = useState(flag.resolutionNotes || '')
  return (
    <article className="mb-3 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-extrabold">{flag.vehicle || flag.flagId}</h3><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${flag.status === 'Resolved' ? 'bg-[var(--br-good-bg)] text-[var(--br-good)]' : flag.groundable === 'Yes' ? 'bg-[var(--br-bad-bg)] text-[var(--br-bad)]' : 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]'}`}>{flag.status || 'New'}{flag.groundable === 'Yes' ? ' · Groundable' : ''}</span></div>
      <p className="text-sm">{flag.issue} · {flag.flaggedBy} · {flag.when}</p>
      <p className="my-2 text-sm">{flag.note}</p>
      {flag.discordUrl ? <a href={flag.discordUrl} target="_blank" rel="noreferrer">Open message ↗</a> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <select aria-label="Status" className="rounded border border-[var(--br-line)] px-2 py-1" value={next} onChange={(event) => setNext(event.target.value)}>{statuses.map((item) => <option key={item}>{item}</option>)}</select>
        <input className="min-w-48 flex-1 rounded border border-[var(--br-line)] px-2 py-1" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Resolution notes" />
        <button type="button" className={btn} onClick={() => { void onSave(flag, next, notes) }}>Save</button>
      </div>
    </article>
  )
}
