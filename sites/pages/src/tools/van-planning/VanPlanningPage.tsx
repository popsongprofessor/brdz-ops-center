import { useEffect, useState } from 'react'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btnPrimary, Crumbs } from '../../components/ui'
import { scriptGet, scriptPost } from '../../lib/appsScript'
import { VAN_DEFAULTS } from './defaults'
import { VP } from './engine'

function money(value: number | undefined) {
  if (value == null || Number.isNaN(value)) return ''
  const rounded = Math.round(value)
  const sign = rounded < 0 ? '−' : ''
  return `${sign}$${Math.abs(rounded).toLocaleString()}`
}

export function VanPlanningPage() {
  const { station } = useStation()
  const [both, setBoth] = useState(false)
  const [live, setLive] = useState<Record<string, unknown>>({})
  const [saved, setSaved] = useState<{ version?: number; stations?: Record<string, unknown>; notes?: { id?: string; station?: string; week?: string; text?: string }[] }>({ stations: {} })
  const [status, setStatus] = useState('Loading van plan…')
  const [bad, setBad] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => { void load() }, [])

  async function load() {
    try {
      const [vans, state] = await Promise.all([
        scriptGet(SCRIPT.robot.url, SCRIPT.robot.key, 'vans').catch(() => ({})),
        scriptGet(SCRIPT.robot.url, SCRIPT.robot.key, 'vansState').catch(() => ({ stations: {}, version: 0, notes: [] })),
      ])
      setLive((vans || {}) as Record<string, unknown>)
      setSaved((state || { stations: {} }) as typeof saved)
      setStatus('Live van plan loaded.')
      setBad(false)
    } catch (error) {
      setStatus(`Could not load van planning: ${error instanceof Error ? error.message : 'failed'}`)
      setBad(true)
    }
  }

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' })
  const view = both ? 'BOTH' : station
  let result: { rows?: { code: string; start: string; end: string; routes?: number; need: number; onHand?: number; gap?: number; net?: number; returned?: number }[]; returns?: { label?: string; vendor?: string; count: number; start: string; notice?: string; station?: string }[]; totals?: Record<string, number> } | null = null
  try {
    const withToday = { ...live, today }
    if (both) {
      const list = (['DII5', 'DII4'] as const).map((id) => VP.compute(VP.merge(VP.defaults(VAN_DEFAULTS, id, withToday), (saved.stations || {})[id] || {})))
      result = VP.combine(list.filter(Boolean))
    } else {
      result = VP.compute(VP.merge(VP.defaults(VAN_DEFAULTS, station, withToday), (saved.stations || {})[station] || {}))
    }
  } catch {
    result = null
  }

  async function askCortex() {
    const response = await scriptPost(SCRIPT.robot.url, SCRIPT.robot.key, { type: 'cortexPullRequest', by: 'Van Planning' })
    setStatus(response.ok === false ? String(response.error) : 'Cortex pull requested.')
    setBad(response.ok === false)
  }

  async function addNote() {
    if (!note.trim()) return
    const response = await scriptPost(SCRIPT.robot.url, SCRIPT.robot.key, { type: 'vansNote', op: 'add', note: { station: both ? 'BOTH' : station, week: '', text: note.trim() } })
    if (response.ok === false) { setStatus(String(response.error)); setBad(true); return }
    setNote('')
    setSaved((current) => ({ ...current, notes: (response.notes as typeof saved.notes) || current.notes }))
  }

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Planning', to: '/planning' }, { label: 'Van Planning' }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Van Planning · {view === 'BOTH' ? 'Both stations' : station}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} aria-pressed={!both} onClick={() => setBoth(false)}>{station}</button>
          <button type="button" className={btnPrimary} aria-pressed={both} onClick={() => setBoth(true)}>Both</button>
          <button type="button" className={btnPrimary} onClick={() => { void load() }}>↻ Refresh</button>
          <button type="button" className={btnPrimary} onClick={() => { void askCortex() }}>Pull Cortex</button>
        </div>
      </div>
      <p className={`mb-3 text-[13px] ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{status}</p>
      {!result?.rows ? <p className="text-[var(--br-muted)]">The plan will appear when the robot has a fleet snapshot. Press Pull Cortex if the route numbers are stale.</p> : (
        <div className="mb-4 overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
          <table className="w-full border-collapse text-sm">
            <thead><tr>{['Week', 'Routes', 'Need', 'On hand', 'Gap', 'Net'].map((heading) => <th key={heading} className="border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase text-[var(--br-muted)]">{heading}</th>)}</tr></thead>
            <tbody>
              {result.rows.slice(0, 8).map((row) => (
                <tr key={row.code}>
                  <td className="px-2 py-2">{row.code} · {VP.md(row.start)}–{VP.md(row.end)}</td>
                  <td className="px-2 py-2">{row.routes ?? ''}</td>
                  <td className="px-2 py-2">{row.need}</td>
                  <td className="px-2 py-2">{row.onHand ?? ''}</td>
                  <td className={`px-2 py-2 font-bold ${(row.gap ?? 0) < 0 ? 'text-[var(--br-bad)]' : ''}`}>{row.gap ?? ''}</td>
                  <td className="px-2 py-2">{money(row.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result?.returns?.length ? <p className="mb-3 text-sm"><b>Returns:</b> {result.returns.map((item) => `${item.station ? `${item.station} ` : ''}−${item.count} ${item.label || item.vendor || 'vans'} (${VP.md(item.start)})`).join('; ')}</p> : null}
      <section className="rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <h3 className="font-extrabold">Notes</h3>
        <ul className="my-2 text-sm">{(saved.notes || []).filter((item) => both || !item.station || item.station === station || item.station === 'BOTH').map((item) => <li key={item.id || item.text}>{item.text}</li>)}</ul>
        <div className="flex gap-2"><input className="flex-1 rounded-lg border border-[var(--br-line)] px-2 py-1" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note for this plan" /><button type="button" className={btnPrimary} onClick={() => { void addNote() }}>Add</button></div>
      </section>
    </>
  )
}
