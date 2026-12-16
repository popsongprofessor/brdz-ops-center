import { useEffect, useState } from 'react'
import { SCRIPT } from '../../config/endpoints'
import { useStation } from '../../context/StationContext'
import { btn, btnPrimary, Crumbs, Note, StatCard } from '../../components/ui'
import { scriptGet, scriptGetFull, scriptPost } from '../../lib/appsScript'
import { computeOffers, defaultStation, isoDate, sundayOf, type OfferRow, type OfferStation } from './math'

export function OffersPage() {
  const { station } = useStation()
  const [data, setData] = useState<OfferStation>(() => defaultStation(station))
  const [status, setStatus] = useState('Loading the shared copy…')
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState('')

  useEffect(() => { void pull(true) }, [station])

  async function pull(first: boolean) {
    try {
      const shared = await scriptGet(SCRIPT.offerShared.url, SCRIPT.offerShared.key, '') as { offerForecast?: Record<string, OfferStation> }
      const remote = shared?.offerForecast?.[station]
      if (remote?.roster) setData({ ...defaultStation(station), ...remote, settings: { ...defaultStation(station).settings, ...remote.settings }, weeks: remote.weeks || {} })
      else if (first) setData(defaultStation(station))
      setStatus(`Shared copy · updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)
      setBad(false)
    } catch {
      setStatus('Could not reach the shared copy — showing the last numbers on this computer.')
      setBad(true)
      setData((current) => current.roster ? current : defaultStation(station))
    }
  }

  async function save(next: OfferStation) {
    setData(next)
    try {
      await scriptPost(SCRIPT.offerShared.url, SCRIPT.offerShared.key, { type: 'station', station, data: next, by: 'Operations Center' })
      setStatus(`Shared copy · saved ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)
      setBad(false)
    } catch {
      setStatus('Could not save to the shared copy. Your change is kept on this computer.')
      setBad(true)
    }
  }

  async function refresh() {
    setBusy(true)
    setStatus('Pulling Real FTE, trainees and job offers…')
    try {
      const body = await scriptGetFull(SCRIPT.offerShared.url, SCRIPT.offerShared.key, 'obc')
      const found = (body.found || {}) as Record<string, Partial<OfferStation['roster']>>
      const hit = found[station]
      if (hit) setData((current) => ({ ...current, roster: { ...current.roster, ...hit } }))
    } catch { setStatus('Could not reach the Onboarding Checklist.') ; setBad(true) }
    try {
      await scriptPost(SCRIPT.robot.url, SCRIPT.robot.key, { type: 'cortexPullRequest', by: 'Operations Center' })
      setStatus('Cortex pull requested. It takes a few minutes; this page re-reads the shared copy.')
      setBad(false)
    } catch { setStatus((current) => `${current} Could not reach the Cortex pull service.`) ; setBad(true) }
    setBusy(false)
  }

  const rows = computeOffers(data)
  const todayKey = isoDate(sundayOf(new Date()))
  const now = rows.find((row) => row.key === todayKey)
  const worst = rows.filter((row) => row.routes).slice().sort((a, b) => a.gap - b.gap)[0]

  function importRoutes() {
    const next = { ...data, weeks: { ...data.weeks } }
    for (const line of paste.split('\n')) {
      const match = line.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*,\s*(\d+)/)
      if (!match) continue
      const date = sundayOf(new Date(Number(match[3]), Number(match[1]) - 1, Number(match[2])))
      const key = isoDate(date)
      next.weeks[key] = { ...(next.weeks[key] || {}), routes: Number(match[4]), src: 'Import' }
    }
    void save(next)
  }

  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Planning', to: '/planning' }, { label: 'Offer Forecast' }]} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-extrabold">Offer Forecast · {station}</h2>
        <div className="flex flex-wrap gap-2">
          <a className={btn} href={SCRIPT.smartRecruiters} target="_blank" rel="noreferrer">SmartRecruiters ↗</a>
          <a className={btn} href={SCRIPT.indeed} target="_blank" rel="noreferrer">Indeed ↗</a>
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => { void refresh() }}>↻ Refresh</button>
        </div>
      </div>
      <p className="mb-3 max-w-4xl text-[var(--br-muted)]">How many job offers to make each week so we have enough drivers for the routes Amazon is planning. Routes are the highest of Flex-up Route Target, Route Target (Okami) and Scheduled routes.</p>
      <p className={`mb-3 text-[13px] ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`}>{status}</p>
      <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <StatCard k="Offers to make this week" v={now ? now.offers : '—'} tone="hot" />
        <label className="rounded-[14px] border border-[var(--br-line)] bg-white px-4 py-3 text-sm text-[var(--br-muted)]">Attrition per week (FTE)
          <input type="number" step="0.5" min="0" className="mt-1 w-full text-3xl font-extrabold text-[var(--br-ink)]" value={data.roster.attritionPerWeek} onChange={(event) => { void save({ ...data, roster: { ...data.roster, attritionPerWeek: Number(event.target.value) } }) }} />
        </label>
        <StatCard k="Biggest shortfall ahead" v={worst ? Math.round(worst.gap) : '—'} />
        <StatCard k="Actual FTE this week" v={now ? Math.round(now.supply * 10) / 10 : '—'} />
      </div>
      <div className="mb-4 overflow-x-auto rounded-[14px] border border-[var(--br-line)] bg-white">
        <table className="w-full border-collapse text-sm">
          <thead><tr>{['Week', 'Routes', 'Flex-up', 'FTE needed', 'Actual FTE', 'FTE difference', 'Offers to make', 'After offers'].map((heading) => <th key={heading} className="border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase text-[var(--br-muted)]">{heading}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => <WeekRow key={row.key} row={row} current={row.key === todayKey} onOffers={(offers) => { const weeks = { ...data.weeks, [row.key]: { ...row.week, offers } }; void save({ ...data, weeks }) }} onFlex={(flex) => { const weeks = { ...data.weeks, [row.key]: { ...row.week, flex } }; void save({ ...data, weeks }) }} />)}
          </tbody>
        </table>
      </div>
      {rows.some((row) => row.capped) ? <Note kind="warn">Some weeks would need more than {15} offers. The suggestion is capped; the rest stays visible in After offers.</Note> : null}
      <details className="rounded-[14px] border border-[var(--br-line)] bg-white p-4">
        <summary className="cursor-pointer font-extrabold">Import routes</summary>
        <p className="my-2 text-[13px] text-[var(--br-muted)]">Paste one week per line: the Sunday the week starts, then the weekly route total, e.g. 12/6/2026, 656.</p>
        <textarea className="min-h-24 w-full rounded-lg border border-[var(--br-line)] p-2 font-mono text-sm" value={paste} onChange={(event) => setPaste(event.target.value)} />
        <button type="button" className={`${btnPrimary} mt-2`} onClick={importRoutes}>Import</button>
      </details>
    </>
  )
}

function WeekRow({ row, current, onOffers, onFlex }: { row: OfferRow; current: boolean; onOffers: (n: number) => void; onFlex: (n: number) => void }) {
  const [month, day] = [row.key.slice(5, 7), row.key.slice(8)]
  return (
    <tr className={current ? 'bg-[#fff7f7]' : ''}>
      <td className="px-2 py-2">{Number(month)}/{Number(day)}</td>
      <td className="px-2 py-2">{row.routes || ''}</td>
      <td className="px-2 py-2"><input type="number" className="w-16 rounded border border-[var(--br-line)] px-1 text-right" value={row.flex} onChange={(event) => onFlex(Number(event.target.value))} /></td>
      <td className="px-2 py-2">{row.routes ? row.fteNeeded.toFixed(1) : ''}</td>
      <td className="px-2 py-2">{row.routes ? row.supply.toFixed(1) : ''}</td>
      <td className="px-2 py-2">{row.routes ? row.gap.toFixed(1) : ''}</td>
      <td className="px-2 py-2 font-extrabold text-[var(--br-red)]"><input type="number" className="w-16 rounded border border-[var(--br-line)] px-1 text-right font-extrabold" value={row.offers} onChange={(event) => onOffers(Number(event.target.value))} />{row.capped ? <span className="block text-[11px]">capped</span> : null}</td>
      <td className="px-2 py-2">{row.routes ? row.final.toFixed(1) : ''}</td>
    </tr>
  )
}
