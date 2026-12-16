import { useEffect, useState } from 'react'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, EmptyState } from '../../components/ui'
import { scriptPost } from '../../lib/appsScript'
import { PaveCore as C } from './core'

export function PavePage() {
  const { station } = useStation()
  const [data, setData] = useState<{ vans?: { vin: string; station?: string; name?: string }[]; sessions?: unknown[]; reports?: Record<string, unknown> } | null>(null)
  const [status, setStatus] = useState('Loading PAVE data…')
  const [bad, setBad] = useState(false)
  const [query, setQuery] = useState('')
  const [below, setBelow] = useState(true)

  useEffect(() => { void load() }, [])

  async function load() {
    try {
      const result = await scriptPost(SCRIPT.robot.url, SCRIPT.paveKey, { action: 'paveData' })
      setData((result.data as typeof data) || (result as unknown as typeof data))
      setStatus('PAVE data loaded.')
      setBad(false)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not load PAVE data')
      setBad(true)
    }
  }

  const vans = (data?.vans || []).filter((van) => !van.station || van.station === station)
  let ranked: { vin: string; name?: string; grade: number | null; fair?: boolean; planCost?: number; hasPave?: boolean }[] = []
  try {
    const evaluated = C.evaluateFleet(vans, { sessions: data?.sessions || [], reports: data?.reports || {} }) as typeof ranked
    ranked = C.rank(evaluated, 'grade') as typeof ranked
  } catch { ranked = [] }
  const shown = ranked.filter((row) => (!below || (row.grade !== null && row.grade < 3)) && (!query || `${row.vin} ${row.name || ''}`.toLowerCase().includes(query.toLowerCase())))
  const compliance = ranked.length ? C.compliance(ranked, { noPave: 'notFair' }) : null

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Fleet', to: '/fleet' }, { label: 'PAVE Damage' }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">PAVE Damage · {station}</h2>
        <button type="button" className={btnPrimary} onClick={() => { void load() }}>↻ Refresh</button>
      </div>
      <p className="mb-3 max-w-3xl text-[var(--br-muted)]">Amazon-owned vans graded from the Wear & Tear SOP. Fair is grade 3 or better (FCS 17 or less). A priority damage caps the grade at Poor.</p>
      <p className={`mb-2 text-sm ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{status}</p>
      {compliance ? <p className="mb-3 text-sm">Compliance {typeof compliance.pct === 'number' ? `${compliance.pct.toFixed?.(1) ?? compliance.pct}%` : ''} · {shown.length} shown · no PAVE on {compliance.noPave ?? 0}</p> : null}
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="rounded border border-[var(--br-line)] px-2 py-1" placeholder="VIN or name" aria-label="Search vans" value={query} onChange={(event) => setQuery(event.target.value)} />
        <label className="text-sm font-bold"><input type="checkbox" className="mr-1" checked={below} onChange={(event) => setBelow(event.target.checked)} />Below grade 3</label>
      </div>
      {shown.length === 0 && !bad ? <EmptyState title="No vans in this view." detail="Import a PAVE export or fleet CSV from the robot, then refresh." /> : (
        <div className="overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
          <table className="w-full border-collapse text-sm">
            <thead><tr>{['Van', 'VIN', 'Grade', 'Fair', 'Plan'].map((heading) => <th key={heading} className="border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase text-[var(--br-muted)]">{heading}</th>)}</tr></thead>
            <tbody>
              {shown.slice(0, 200).map((row) => (
                <tr key={row.vin}><td className="px-2 py-2">{row.name || ''}</td><td className="px-2 py-2 font-mono text-xs">{row.vin}</td><td className="px-2 py-2">{row.grade ?? '—'} {row.grade != null ? C.gradeName(row.grade) : ''}</td><td className="px-2 py-2">{row.fair || C.isFair(row.grade) ? 'Yes' : 'No'}</td><td className="px-2 py-2">{row.planCost != null ? `$${Math.round(row.planCost)}` : ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-[var(--br-muted)]">Report links use PAVE when a session key is present. Grades use the same FCS bands as the live Fleet block.</p>
      <button type="button" className={`${btn} mt-2`} onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.accept = '.csv,text/csv'; input.onchange = () => { const file = input.files?.[0]; if (!file) return; void file.text().then((csv) => { const parsed = C.csvObjects(csv); const action = C.isFleetCsv(parsed.headers) ? 'paveImportFleet' : 'paveImportSessions'; return scriptPost(SCRIPT.robot.url, SCRIPT.paveKey, { action, csv, fileName: file.name, by: 'Operations Center' }).then(() => load()) }) }; input.click() }}>Import CSV</button>
    </>
  )
}
